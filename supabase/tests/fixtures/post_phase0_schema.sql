-- Baggers (golf-pool) live schema export, Supabase project iijfldracspwgezcwhtg
-- Taken 2026-12-08 from master 51c8f5b, AFTER migration phase0_security (20261208140029). READ-ONLY export; reconstructed from catalogs.
-- Used as the starting schema for supabase/tests/run-multipool.sh. Reference/restore aid. For a faithful restore of structure+data prefer the JSON data dumps + this file. No secrets included.

create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists "pgcrypto" with schema extensions;
set check_function_bodies = off;
create schema if not exists private;

-- ===== TABLES =====
create table public.baggers (
  "id" uuid default gen_random_uuid() not null,
  "name" text not null,
  "email" text not null,
  "created_at" timestamp with time zone default now(),
  "avatar_url" text,
  "username" text,
  "dob" date,
  "ghin_number" text,
  "driver" text,
  "fairway_wood" text,
  "irons" text,
  "putter" text,
  "golf_ball" text,
  "shirt_brands" text[],
  "pant_brands" text[],
  "shoe_brands" text[],
  "weather_gear_brands" text[],
  "custom_shirt" text,
  "custom_pant" text,
  "custom_shoe" text,
  "custom_weather" text,
  "pools" text[] default ARRAY['main'::text],
  "is_active" boolean default true,
  constraint "baggers_pkey" PRIMARY KEY (id),
  constraint "baggers_email_key" UNIQUE (email)
);
create table public.contest_members (
  "id" uuid default gen_random_uuid() not null,
  "name" text not null,
  "email" text,
  "bagger_id" uuid,
  "created_at" timestamp with time zone default now(),
  "pools" text[] default ARRAY['contest'::text],
  "avatar_url" text,
  "username" text,
  "dob" date,
  "ghin_number" text,
  "driver" text,
  "fairway_wood" text,
  "irons" text,
  "putter" text,
  "golf_ball" text,
  "shirt_brands" text[],
  "pant_brands" text[],
  "shoe_brands" text[],
  "weather_gear_brands" text[],
  "custom_shirt" text,
  "custom_pant" text,
  "custom_shoe" text,
  "custom_weather" text,
  "is_active" boolean default true,
  constraint "contest_members_pkey" PRIMARY KEY (id)
);
create table public.contest_picks (
  "id" uuid default gen_random_uuid() not null,
  "member_id" uuid,
  "tournament_id" uuid,
  "golfer_name" text not null,
  "datagolf_name" text,
  "submitted_at" timestamp with time zone default now(),
  "tiebreaker" integer,
  constraint "contest_picks_pkey" PRIMARY KEY (id),
  constraint "contest_picks_member_id_tournament_id_golfer_name_key" UNIQUE (member_id, tournament_id, golfer_name)
);
create table public.contest_scores (
  "id" uuid default gen_random_uuid() not null,
  "pick_id" uuid,
  "member_id" uuid,
  "tournament_id" uuid,
  "golfer_name" text,
  "datagolf_name" text,
  "owgr_rank" integer,
  "finish_position" integer,
  "weighting" integer,
  "net_points" integer,
  "round_date" date default CURRENT_DATE,
  "updated_at" timestamp with time zone default now(),
  constraint "contest_scores_pkey" PRIMARY KEY (id)
);
create table public.contest_tournaments (
  "id" uuid default gen_random_uuid() not null,
  "tournament_id" uuid,
  "created_at" timestamp with time zone default now(),
  constraint "contest_tournaments_pkey" PRIMARY KEY (id)
);
create table public.datagolf_raw (
  "id" uuid default gen_random_uuid() not null,
  "endpoint" text not null,
  "data" jsonb not null,
  "created_at" timestamp with time zone default now(),
  constraint "datagolf_raw_pkey" PRIMARY KEY (id)
);
create table public.earnings_sync_log (
  "id" uuid default gen_random_uuid() not null,
  "tournament_id" uuid,
  "synced_at" timestamp with time zone default now(),
  "picks_updated" integer,
  "total_earnings" numeric,
  "first_found_at" timestamp with time zone,
  "notes" text,
  constraint "earnings_sync_log_pkey" PRIMARY KEY (id)
);
create table public.field_refresh_log (
  "id" uuid default gen_random_uuid() not null,
  "tournament_id" uuid,
  "refreshed_at" timestamp with time zone default now(),
  "player_count" integer,
  "first_field_found_at" timestamp with time zone,
  "run_number" integer,
  "notes" text,
  constraint "field_refresh_log_pkey" PRIMARY KEY (id)
);
create table public.pick_audit_log (
  "id" uuid default gen_random_uuid() not null,
  "created_at" timestamp with time zone default now() not null,
  "actor_id" uuid,
  "actor_email" text,
  "action" text not null,
  "table_name" text not null,
  "row_id" uuid,
  "subject_id" uuid,
  "tournament_id" uuid,
  "old_value" jsonb,
  "new_value" jsonb,
  constraint "pick_audit_log_pkey" PRIMARY KEY (id),
  constraint "pick_audit_log_action_chk" CHECK ((action = ANY (ARRAY['insert'::text, 'update'::text, 'delete'::text]))),
  constraint "pick_audit_log_table_chk" CHECK ((table_name = ANY (ARRAY['picks'::text, 'contest_picks'::text])))
);
create table public.picks (
  "id" uuid default gen_random_uuid() not null,
  "bagger_id" uuid,
  "tournament_id" uuid,
  "golfer_name" text not null,
  "earnings" numeric default 0,
  "submitted_at" timestamp with time zone default now(),
  "finish_position" integer,
  "datagolf_name" text,
  constraint "picks_pkey" PRIMARY KEY (id),
  constraint "picks_bagger_id_tournament_id_key" UNIQUE (bagger_id, tournament_id),
  constraint "unique_bagger_golfer_season" UNIQUE (bagger_id, golfer_name)
);
create table public.posts (
  "id" uuid default gen_random_uuid() not null,
  "bagger_name" text not null,
  "content" text not null,
  "category" text default 'banter'::text not null,
  "reactions" jsonb default '{}'::jsonb,
  "created_at" timestamp with time zone default now(),
  "image_url" text,
  constraint "posts_pkey" PRIMARY KEY (id)
);
create table public.tournament_results (
  "id" uuid default gen_random_uuid() not null,
  "tournament_id" uuid,
  "datagolf_event_id" integer,
  "player_name" text,
  "datagolf_name" text,
  "dg_id" integer,
  "fin_text" text,
  "finish_position" integer,
  "earnings" numeric,
  "r1" numeric,
  "r2" numeric,
  "r3" numeric,
  "r4" numeric,
  "total_to_par" numeric,
  "made_cut" boolean,
  "synced_at" timestamp with time zone default now(),
  constraint "tournament_results_pkey" PRIMARY KEY (id),
  constraint "tournament_results_tournament_id_datagolf_name_key" UNIQUE (tournament_id, datagolf_name)
);
create table public.tournaments (
  "id" uuid default gen_random_uuid() not null,
  "week_number" integer not null,
  "name" text not null,
  "course" text,
  "purse" numeric,
  "start_date" date,
  "end_date" date,
  "is_locked" boolean default false,
  "created_at" timestamp with time zone default now(),
  "picks_locked" boolean default false,
  "pick_deadline" timestamp with time zone,
  "datagolf_event_id" integer,
  "pool_week" integer,
  "logo_url" text,
  "is_pool_event" boolean default true,
  "end_datetime" timestamp with time zone,
  "contest_scoring_method" text default 'original'::text,
  constraint "tournaments_pkey" PRIMARY KEY (id),
  constraint "tournaments_week_number_key" UNIQUE (week_number)
);
create table public.weekly_field (
  "id" uuid default gen_random_uuid() not null,
  "player_name" text not null,
  "dg_id" integer,
  "owgr_rank" integer,
  "amateur" boolean default false,
  "updated_at" timestamp with time zone default now(),
  "event_name" text,
  "event_id" text,
  "display_name" text,
  "datagolf_name" text,
  "current_position" integer,
  "current_score" text,
  "score_r1" integer,
  "score_r2" integer,
  "score_r3" integer,
  "score_r4" integer,
  "total_score" integer,
  "score_to_par" integer,
  "total_to_par" integer,
  "current_round_score" integer,
  "thru" integer,
  "r1" integer,
  "r2" integer,
  "r3" integer,
  "r4" integer,
  "made_cut" boolean,
  constraint "weekly_field_pkey" PRIMARY KEY (id),
  constraint "weekly_field_dg_id_key" UNIQUE (dg_id)
);

-- ===== FOREIGN KEYS =====
alter table public.contest_members add constraint "contest_members_bagger_id_fkey" FOREIGN KEY (bagger_id) REFERENCES baggers(id);
alter table public.contest_picks add constraint "contest_picks_member_id_fkey" FOREIGN KEY (member_id) REFERENCES contest_members(id);
alter table public.contest_picks add constraint "contest_picks_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);
alter table public.contest_scores add constraint "contest_scores_member_id_fkey" FOREIGN KEY (member_id) REFERENCES contest_members(id);
alter table public.contest_scores add constraint "contest_scores_pick_id_fkey" FOREIGN KEY (pick_id) REFERENCES contest_picks(id);
alter table public.contest_scores add constraint "contest_scores_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);
alter table public.contest_tournaments add constraint "contest_tournaments_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);
alter table public.earnings_sync_log add constraint "earnings_sync_log_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);
alter table public.field_refresh_log add constraint "field_refresh_log_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);
alter table public.picks add constraint "picks_bagger_id_fkey" FOREIGN KEY (bagger_id) REFERENCES baggers(id) ON DELETE CASCADE;
alter table public.picks add constraint "picks_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE;
alter table public.tournament_results add constraint "tournament_results_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);

-- ===== INDEXES (non-constraint) =====
CREATE INDEX baggers_email_lower_idx ON public.baggers USING btree (lower(email));
CREATE INDEX contest_members_email_lower_idx ON public.contest_members USING btree (lower(email));
CREATE INDEX pick_audit_log_created_at_idx ON public.pick_audit_log USING btree (created_at DESC);
CREATE UNIQUE INDEX no_repeat_golfer ON public.picks USING btree (bagger_id, lower(golfer_name));
CREATE INDEX idx_tournament_results_datagolf_name ON public.tournament_results USING btree (datagolf_name);
CREATE INDEX idx_tournament_results_tournament_id ON public.tournament_results USING btree (tournament_id);

-- ===== ROW LEVEL SECURITY =====
alter table public.picks enable row level security;
alter table public.posts enable row level security;
alter table public.datagolf_raw enable row level security;
alter table public.earnings_sync_log enable row level security;
alter table public.field_refresh_log enable row level security;
alter table public.contest_tournaments enable row level security;
alter table public.contest_members enable row level security;
alter table public.contest_picks enable row level security;
alter table public.pick_audit_log enable row level security;
alter table public.weekly_field enable row level security;
alter table public.tournament_results enable row level security;
alter table public.baggers enable row level security;
alter table public.contest_scores enable row level security;
alter table public.tournaments enable row level security;

-- ===== FUNCTIONS (public + private) =====
-- private.audit_pick_override()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.audit_pick_override()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  old_row jsonb;
  new_row jsonb;
  row_data jsonb;
  subject uuid;
  tournament uuid;
  own_subject uuid;
  is_override boolean;
begin
  if tg_op <> 'INSERT' then
    old_row := to_jsonb(old);
  end if;
  if tg_op <> 'DELETE' then
    new_row := to_jsonb(new);
  end if;
  row_data := coalesce(new_row, old_row);
  tournament := nullif(row_data ->> 'tournament_id', '')::uuid;

  if tg_table_name = 'picks' then
    subject := nullif(row_data ->> 'bagger_id', '')::uuid;
    own_subject := private.bagger_id_for_session();
  else
    subject := nullif(row_data ->> 'member_id', '')::uuid;
    own_subject := private.contest_member_id_for_session();
  end if;

  is_override := private.is_admin()
    and not private.is_trusted_writer()
    and (
      not private.picks_are_open(tournament)
      or subject is distinct from own_subject
    );

  if is_override then
    insert into public.pick_audit_log (
      actor_id,
      actor_email,
      action,
      table_name,
      row_id,
      subject_id,
      tournament_id,
      old_value,
      new_value
    ) values (
      auth.uid(),
      nullif(private.jwt_email(), ''),
      lower(tg_op),
      tg_table_name,
      nullif(row_data ->> 'id', '')::uuid,
      subject,
      tournament,
      old_row,
      new_row
    );
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

-- private.bagger_id_for_session()  secdef=True owner=postgres acl=['postgres=X/postgres', 'authenticated=X/postgres']
CREATE OR REPLACE FUNCTION private.bagger_id_for_session()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select b.id
  from public.baggers b
  where b.email is not null
    and lower(b.email) = private.jwt_email()
  order by b.created_at
  limit 1;
$function$;

-- private.can_see_pii(row_email text)  secdef=False owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.can_see_pii(row_email text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select private.is_admin()
    or (
      row_email is not null
      and private.jwt_email() <> ''
      and lower(row_email) = private.jwt_email()
    );
$function$;

-- private.contest_member_id_for_session()  secdef=True owner=postgres acl=['postgres=X/postgres', 'authenticated=X/postgres']
CREATE OR REPLACE FUNCTION private.contest_member_id_for_session()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select c.id
  from public.contest_members c
  where c.email is not null
    and lower(c.email) = private.jwt_email()
  order by c.created_at
  limit 1;
$function$;

-- private.guard_baggers_write()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.guard_baggers_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'only an admin can add baggers';
  end if;

  if new.id is distinct from old.id then
    raise exception 'bagger id cannot be changed';
  end if;

  if new.id = private.bagger_id_for_session() then
    if new.is_active is distinct from old.is_active
       or new.pools is distinct from old.pools
       or new.created_at is distinct from old.created_at then
      raise exception 'only an admin can change membership';
    end if;
    return new;
  end if;

  if (to_jsonb(new) - 'avatar_url') is distinct from (to_jsonb(old) - 'avatar_url') then
    raise exception 'you can only edit your own profile';
  end if;

  return new;
end;
$function$;

-- private.guard_contest_members_write()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.guard_contest_members_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'only an admin can add contest members';
  end if;

  if new.id is distinct from old.id
     or new.id is distinct from private.contest_member_id_for_session() then
    raise exception 'you can only edit your own profile';
  end if;

  if new.is_active is distinct from old.is_active
     or new.pools is distinct from old.pools
     or new.bagger_id is distinct from old.bagger_id
     or new.created_at is distinct from old.created_at then
    raise exception 'only an admin can change membership';
  end if;

  return new;
end;
$function$;

-- private.guard_contest_picks_write()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.guard_contest_picks_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  member_id uuid := private.contest_member_id_for_session();
begin
  if private.is_trusted_writer() or private.is_admin() then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.member_id is distinct from member_id
       or not private.picks_are_open(old.tournament_id) then
      raise exception 'you can only delete your own contest picks before the deadline';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.member_id is distinct from member_id
       or not private.picks_are_open(new.tournament_id) then
      raise exception 'you can only add your own contest picks before the deadline';
    end if;
    return new;
  end if;

  if old.member_id is distinct from member_id
     or new.member_id is distinct from old.member_id
     or new.tournament_id is distinct from old.tournament_id
     or not private.picks_are_open(old.tournament_id) then
    raise exception 'you can only change your own contest picks before the deadline';
  end if;
  return new;
end;
$function$;

-- private.guard_picks_write()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.guard_picks_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.bagger_id is distinct from private.bagger_id_for_session() then
      raise exception 'you can only create your own pick';
    end if;
    if not private.picks_are_open(new.tournament_id) then
      raise exception 'picks are closed for this tournament';
    end if;
    new.earnings := 0;
    new.finish_position := null;
    return new;
  end if;

  if old.bagger_id is distinct from private.bagger_id_for_session()
     or new.bagger_id is distinct from old.bagger_id
     or new.tournament_id is distinct from old.tournament_id then
    raise exception 'you can only change your own pick';
  end if;
  if not private.picks_are_open(old.tournament_id) then
    raise exception 'picks are closed for this tournament';
  end if;

  new.earnings := old.earnings;
  new.finish_position := old.finish_position;
  new.submitted_at := old.submitted_at;
  return new;
end;
$function$;

-- private.guard_tournaments_update()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.guard_tournaments_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if (to_jsonb(new) - 'contest_scoring_method')
       is distinct from (to_jsonb(old) - 'contest_scoring_method') then
    raise exception 'only an admin can change tournament details';
  end if;

  if new.contest_scoring_method is not null
     and new.contest_scoring_method not in ('original', 'standard_bet') then
    raise exception 'unknown contest scoring method';
  end if;

  return new;
end;
$function$;

-- private.is_admin()  secdef=False owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select private.jwt_email() = 'kjbialek@gmail.com';
$function$;

-- private.is_trusted_writer()  secdef=False owner=postgres acl=['postgres=X/postgres']
CREATE OR REPLACE FUNCTION private.is_trusted_writer()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select
    coalesce(auth.jwt() ->> 'role', '') = 'service_role'
    or (
      coalesce(auth.jwt() ->> 'role', '') = ''
      and session_user in ('postgres', 'supabase_admin')
    );
$function$;

-- private.jwt_email()  secdef=False owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.jwt_email()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$function$;

-- private.picks_are_open(p_tournament_id uuid)  secdef=True owner=postgres acl=['postgres=X/postgres', 'authenticated=X/postgres']
CREATE OR REPLACE FUNCTION private.picks_are_open(p_tournament_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.tournaments t
    where t.id = p_tournament_id
      and coalesce(t.picks_locked, false) = false
      and (t.pick_deadline is null or t.pick_deadline > now())
  );
$function$;

-- public.rls_auto_enable()  secdef=True owner=postgres acl=['=X/postgres', 'postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

-- ===== VIEWS =====
create or replace view public.baggers_safe with (security_barrier=true, security_invoker=false) as
 SELECT id,
    name,
    username,
    avatar_url,
    pools,
    is_active,
    created_at,
        CASE
            WHEN private.can_see_pii(email) THEN email
            ELSE NULL::text
        END AS email,
        CASE
            WHEN private.can_see_pii(email) THEN dob
            ELSE NULL::date
        END AS dob,
        CASE
            WHEN private.can_see_pii(email) THEN ghin_number
            ELSE NULL::text
        END AS ghin_number,
        CASE
            WHEN private.can_see_pii(email) THEN driver
            ELSE NULL::text
        END AS driver,
        CASE
            WHEN private.can_see_pii(email) THEN fairway_wood
            ELSE NULL::text
        END AS fairway_wood,
        CASE
            WHEN private.can_see_pii(email) THEN irons
            ELSE NULL::text
        END AS irons,
        CASE
            WHEN private.can_see_pii(email) THEN putter
            ELSE NULL::text
        END AS putter,
        CASE
            WHEN private.can_see_pii(email) THEN golf_ball
            ELSE NULL::text
        END AS golf_ball,
        CASE
            WHEN private.can_see_pii(email) THEN shirt_brands
            ELSE NULL::text[]
        END AS shirt_brands,
        CASE
            WHEN private.can_see_pii(email) THEN pant_brands
            ELSE NULL::text[]
        END AS pant_brands,
        CASE
            WHEN private.can_see_pii(email) THEN shoe_brands
            ELSE NULL::text[]
        END AS shoe_brands,
        CASE
            WHEN private.can_see_pii(email) THEN weather_gear_brands
            ELSE NULL::text[]
        END AS weather_gear_brands,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shirt
            ELSE NULL::text
        END AS custom_shirt,
        CASE
            WHEN private.can_see_pii(email) THEN custom_pant
            ELSE NULL::text
        END AS custom_pant,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shoe
            ELSE NULL::text
        END AS custom_shoe,
        CASE
            WHEN private.can_see_pii(email) THEN custom_weather
            ELSE NULL::text
        END AS custom_weather
   FROM baggers b;

create or replace view public.contest_members_safe with (security_barrier=true, security_invoker=false) as
 SELECT id,
    name,
    username,
    avatar_url,
    bagger_id,
    pools,
    is_active,
    created_at,
        CASE
            WHEN private.can_see_pii(email) THEN email
            ELSE NULL::text
        END AS email,
        CASE
            WHEN private.can_see_pii(email) THEN dob
            ELSE NULL::date
        END AS dob,
        CASE
            WHEN private.can_see_pii(email) THEN ghin_number
            ELSE NULL::text
        END AS ghin_number,
        CASE
            WHEN private.can_see_pii(email) THEN driver
            ELSE NULL::text
        END AS driver,
        CASE
            WHEN private.can_see_pii(email) THEN fairway_wood
            ELSE NULL::text
        END AS fairway_wood,
        CASE
            WHEN private.can_see_pii(email) THEN irons
            ELSE NULL::text
        END AS irons,
        CASE
            WHEN private.can_see_pii(email) THEN putter
            ELSE NULL::text
        END AS putter,
        CASE
            WHEN private.can_see_pii(email) THEN golf_ball
            ELSE NULL::text
        END AS golf_ball,
        CASE
            WHEN private.can_see_pii(email) THEN shirt_brands
            ELSE NULL::text[]
        END AS shirt_brands,
        CASE
            WHEN private.can_see_pii(email) THEN pant_brands
            ELSE NULL::text[]
        END AS pant_brands,
        CASE
            WHEN private.can_see_pii(email) THEN shoe_brands
            ELSE NULL::text[]
        END AS shoe_brands,
        CASE
            WHEN private.can_see_pii(email) THEN weather_gear_brands
            ELSE NULL::text[]
        END AS weather_gear_brands,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shirt
            ELSE NULL::text
        END AS custom_shirt,
        CASE
            WHEN private.can_see_pii(email) THEN custom_pant
            ELSE NULL::text
        END AS custom_pant,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shoe
            ELSE NULL::text
        END AS custom_shoe,
        CASE
            WHEN private.can_see_pii(email) THEN custom_weather
            ELSE NULL::text
        END AS custom_weather
   FROM contest_members c;

-- ===== TRIGGERS (public tables) =====
CREATE TRIGGER baggers_guard_write BEFORE INSERT OR UPDATE ON public.baggers FOR EACH ROW EXECUTE FUNCTION private.guard_baggers_write();
CREATE TRIGGER contest_members_guard_write BEFORE INSERT OR UPDATE ON public.contest_members FOR EACH ROW EXECUTE FUNCTION private.guard_contest_members_write();
CREATE TRIGGER contest_picks_audit_override AFTER INSERT OR DELETE OR UPDATE ON public.contest_picks FOR EACH ROW EXECUTE FUNCTION private.audit_pick_override();
CREATE TRIGGER contest_picks_guard_write BEFORE INSERT OR DELETE OR UPDATE ON public.contest_picks FOR EACH ROW EXECUTE FUNCTION private.guard_contest_picks_write();
CREATE TRIGGER picks_audit_override AFTER INSERT OR DELETE OR UPDATE ON public.picks FOR EACH ROW EXECUTE FUNCTION private.audit_pick_override();
CREATE TRIGGER picks_guard_write BEFORE INSERT OR UPDATE ON public.picks FOR EACH ROW EXECUTE FUNCTION private.guard_picks_write();
CREATE TRIGGER tournaments_guard_update BEFORE UPDATE ON public.tournaments FOR EACH ROW EXECUTE FUNCTION private.guard_tournaments_update();

-- ===== POLICIES =====
create policy "baggers_admin_all" on public.baggers as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "baggers_select" on public.baggers as permissive for select to anon, authenticated using (true);
create policy "baggers_update_member" on public.baggers as permissive for update to authenticated using (true) with check (true);
create policy "contest_members_admin_all" on public.contest_members as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "contest_members_select" on public.contest_members as permissive for select to anon, authenticated using (true);
create policy "contest_members_update_own" on public.contest_members as permissive for update to authenticated using ((id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session))) with check ((id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session)));
create policy "contest_picks_admin_all" on public.contest_picks as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "contest_picks_delete_own" on public.contest_picks as permissive for delete to authenticated using (((member_id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session)) AND ( SELECT private.picks_are_open(contest_picks.tournament_id) AS picks_are_open)));
create policy "contest_picks_insert_own" on public.contest_picks as permissive for insert to authenticated with check (((member_id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session)) AND ( SELECT private.picks_are_open(contest_picks.tournament_id) AS picks_are_open)));
create policy "contest_picks_select" on public.contest_picks as permissive for select to anon, authenticated using (true);
create policy "contest_picks_update_own" on public.contest_picks as permissive for update to authenticated using (((member_id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session)) AND ( SELECT private.picks_are_open(contest_picks.tournament_id) AS picks_are_open))) with check (((member_id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session)) AND ( SELECT private.picks_are_open(contest_picks.tournament_id) AS picks_are_open)));
create policy "Public read contest_scores" on public.contest_scores as permissive for select to anon, authenticated using (true);
create policy "contest_scores_admin_write" on public.contest_scores as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "Public read contest_tournaments" on public.contest_tournaments as permissive for select to anon, authenticated using (true);
create policy "auth read datagolf_raw" on public.datagolf_raw as permissive for select to authenticated using (true);
create policy "pick_audit_log_admin_select" on public.pick_audit_log as permissive for select to authenticated using (( SELECT private.is_admin() AS is_admin));
create policy "picks_admin_all" on public.picks as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "picks_insert_own" on public.picks as permissive for insert to authenticated with check (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open) AND (COALESCE(earnings, (0)::numeric) = (0)::numeric) AND (finish_position IS NULL)));
create policy "picks_select" on public.picks as permissive for select to anon, authenticated using (true);
create policy "picks_update_own" on public.picks as permissive for update to authenticated using (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open))) with check (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open)));
create policy "authenticated users can delete posts" on public.posts as permissive for delete to authenticated using (true);
create policy "authenticated users can insert posts" on public.posts as permissive for insert to authenticated with check (true);
create policy "authenticated users can read posts" on public.posts as permissive for select to authenticated using (true);
create policy "authenticated users can update posts" on public.posts as permissive for update to authenticated using (true);
create policy "Members can update contest scoring method" on public.tournaments as permissive for update to authenticated using (true) with check (true);
create policy "authenticated users can read tournaments" on public.tournaments as permissive for select to authenticated using (true);
create policy "public read tournaments" on public.tournaments as permissive for select to anon using (true);
create policy "authenticated users can read field" on public.weekly_field as permissive for select to authenticated using (true);
create policy "public read weekly_field" on public.weekly_field as permissive for select to anon using (true);

-- ===== GRANTS (table-level) =====
grant DELETE, INSERT, UPDATE on public.baggers to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.baggers to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.baggers_safe to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.baggers_safe to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.baggers_safe to service_role;
grant DELETE, INSERT, UPDATE on public.contest_members to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_members to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_members_safe to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_members_safe to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_members_safe to service_role;
grant SELECT on public.contest_picks to anon;
grant DELETE, INSERT, SELECT, UPDATE on public.contest_picks to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_picks to service_role;
grant SELECT on public.contest_scores to anon;
grant DELETE, INSERT, SELECT, UPDATE on public.contest_scores to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_scores to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_tournaments to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_tournaments to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_tournaments to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.datagolf_raw to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.datagolf_raw to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.earnings_sync_log to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.earnings_sync_log to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.field_refresh_log to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.field_refresh_log to service_role;
grant SELECT on public.pick_audit_log to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.pick_audit_log to service_role;
grant SELECT on public.picks to anon;
grant DELETE, INSERT, SELECT, UPDATE on public.picks to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.picks to service_role;
grant SELECT on public.posts to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.posts to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.posts to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.tournament_results to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.tournament_results to service_role;
grant SELECT on public.tournaments to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.tournaments to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.tournaments to service_role;
grant SELECT on public.weekly_field to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.weekly_field to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.weekly_field to service_role;

-- ===== GRANTS (column-level, only where not covered by table-level) =====
grant SELECT (avatar_url, id, is_active, name, pools, username) on public.baggers to anon;
grant SELECT (avatar_url, created_at, custom_pant, custom_shirt, custom_shoe, custom_weather, driver, fairway_wood, golf_ball, id, irons, is_active, name, pant_brands, pools, putter, shirt_brands, shoe_brands, username, weather_gear_brands) on public.baggers to authenticated;
grant SELECT (avatar_url, bagger_id, id, is_active, name, pools, username) on public.contest_members to anon;
grant SELECT (avatar_url, bagger_id, created_at, custom_pant, custom_shirt, custom_shoe, custom_weather, driver, fairway_wood, golf_ball, id, irons, is_active, name, pant_brands, pools, putter, shirt_brands, shoe_brands, username, weather_gear_brands) on public.contest_members to authenticated;
grant UPDATE (contest_scoring_method) on public.tournaments to authenticated;

-- ===== SCHEMA ACLs =====
-- schema public: ['pg_database_owner=UC/pg_database_owner', '=U/pg_database_owner', 'postgres=U/pg_database_owner', 'anon=U/pg_database_owner', 'authenticated=U/pg_database_owner', 'service_role=U/pg_database_owner']
-- schema private: ['postgres=UC/postgres', 'anon=U/postgres', 'authenticated=U/postgres', 'service_role=U/postgres']

-- pg_cron jobs: see pg_cron_jobs_REDACTED.json (auth headers redacted)