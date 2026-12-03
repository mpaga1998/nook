-- Baseline schema for nook (Supabase project zpxcdigpvxwmcylqufqm).
--
-- Reconstructed on 2026-12-03 from the live database catalogs (pg_catalog,
-- pg_policies, storage.buckets). It reflects the production schema as of that
-- date, including every change previously applied by hand in the SQL editor.
-- The older incremental files were moved to supabase/migrations_archive/ for
-- history; `supabase db reset` now builds the whole schema from this file.
--
-- Not included: Supabase-managed schemas (auth, storage internals, vault,
-- realtime), default extensions (pgcrypto, uuid-ossp, pg_stat_statements in
-- schema `extensions`) and Supabase's default role grants.

-- ── Sequences ──────────────────────────────────────────────────────────────
create sequence if not exists public.rate_limits_id_seq;

-- ── Tables ─────────────────────────────────────────────────────────────────
create table public.follows (
  id uuid default gen_random_uuid() not null,
  follower_id uuid not null,
  followee_id uuid not null,
  created_at timestamp with time zone default now() not null,
  constraint follows_pkey PRIMARY KEY (id),
  constraint follows_one_per_pair UNIQUE (follower_id, followee_id),
  constraint follows_no_self CHECK ((follower_id <> followee_id))
);

create table public.geocode_cache (
  place_key text not null,
  lat double precision not null,
  lng double precision not null,
  created_at timestamp with time zone default now(),
  constraint geocode_cache_pkey PRIMARY KEY (place_key)
);

create table public.itineraries (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  title text not null,
  markdown_content text not null,
  arrival_location text,
  departure_location text,
  start_date date,
  end_date date,
  travel_pace text,
  budget text,
  interests text[],
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  is_public boolean default false not null,
  trip_type text,
  constraint itineraries_pkey PRIMARY KEY (id),
  constraint itineraries_trip_type_chk CHECK (((trip_type IS NULL) OR (trip_type = ANY (ARRAY['solo_wanderer'::text, 'hostel_hop'::text, 'friends_budget'::text, 'slow_travel'::text, 'first_abroad'::text, 'work_exchange'::text]))))
);

create table public.itinerary_cache (
  user_id uuid not null,
  trip_key text not null,
  markdown text not null,
  created_at timestamp with time zone default now(),
  constraint itinerary_cache_pkey PRIMARY KEY (user_id, trip_key)
);

create table public.itinerary_places (
  id uuid default gen_random_uuid() not null,
  itinerary_id uuid not null,
  name text not null,
  day integer not null,
  type text not null,
  context text,
  lat double precision not null,
  lng double precision not null,
  created_at timestamp with time zone default now(),
  constraint itinerary_places_pkey PRIMARY KEY (id),
  constraint itinerary_places_type_check CHECK ((type = ANY (ARRAY['food'::text, 'sight'::text, 'nightlife'::text, 'shop'::text, 'transport'::text, 'accommodation'::text])))
);

create table public.notifications (
  id uuid default gen_random_uuid() not null,
  recipient_id uuid not null,
  actor_id uuid not null,
  kind text not null,
  pin_id uuid,
  created_at timestamp with time zone default now() not null,
  read_at timestamp with time zone,
  constraint notifications_pkey PRIMARY KEY (id),
  constraint notifications_kind_check CHECK ((kind = ANY (ARRAY['like'::text, 'bookmark'::text, 'follow'::text, 'comment'::text]))),
  constraint notifications_pin_id_shape CHECK ((((kind = ANY (ARRAY['like'::text, 'bookmark'::text, 'comment'::text])) AND (pin_id IS NOT NULL)) OR ((kind = 'follow'::text) AND (pin_id IS NULL))))
);

create table public.pin_bookmarks (
  id uuid default gen_random_uuid() not null,
  pin_id uuid not null,
  user_id uuid not null,
  created_at timestamp without time zone default now(),
  constraint pin_bookmarks_pkey PRIMARY KEY (id),
  constraint pin_bookmarks_pin_id_user_id_key UNIQUE (pin_id, user_id)
);

create table public.pin_comments (
  id uuid default gen_random_uuid() not null,
  pin_id uuid not null,
  user_id uuid not null,
  body text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint pin_comments_pkey PRIMARY KEY (id),
  constraint pin_comments_body_length CHECK (((char_length(body) >= 1) AND (char_length(body) <= 1000)))
);

-- Legacy table (pre-dates pin_reactions); unused by the app.
create table public.pin_likes (
  pin_id uuid not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null,
  constraint pin_likes_pkey PRIMARY KEY (pin_id, user_id)
);

create table public.pin_reactions (
  pin_id uuid not null,
  user_id uuid not null,
  kind text not null,
  created_at timestamp with time zone default now() not null,
  constraint pin_reactions_pkey PRIMARY KEY (pin_id, user_id),
  constraint pin_reactions_kind_check CHECK ((kind = ANY (ARRAY['like'::text, 'dislike'::text])))
);

create table public.pin_reports (
  id uuid default gen_random_uuid() not null,
  pin_id uuid not null,
  reporter_id uuid not null,
  reason text not null,
  created_at timestamp with time zone default now() not null,
  constraint pin_reports_pkey PRIMARY KEY (id),
  constraint pin_reports_one_per_user UNIQUE (pin_id, reporter_id)
);

create table public.pins (
  id uuid default gen_random_uuid() not null,
  created_at timestamp with time zone default now() not null,
  created_by uuid not null,
  title text not null,
  description text,
  tip text[] default '{}'::text[],
  image_urls text[] default '{}'::text[] not null,
  category text not null,
  lat double precision not null,
  lng double precision not null,
  tips text[] default '{}'::text[] not null,
  bookmark_count integer default 0,
  report_count integer default 0 not null,
  is_hidden boolean default false not null,
  comment_count integer default 0 not null,
  source_url text,
  source_author text,
  source_platform text,
  constraint pins_pkey PRIMARY KEY (id),
  constraint pins_category_check CHECK ((category = ANY (ARRAY['food'::text, 'nightlife'::text, 'sight'::text, 'shop'::text, 'beach'::text, 'other'::text]))),
  constraint pins_source_platform_check CHECK (((source_platform IS NULL) OR (source_platform = ANY (ARRAY['tiktok'::text, 'pinterest'::text, 'instagram'::text]))))
);

create table public.profiles (
  id uuid not null,
  created_at timestamp with time zone default now() not null,
  first_name text,
  last_name text,
  username text not null,
  role text default 'traveler'::text not null,
  hostel_name text,
  country_code text,
  avatar_url text,
  dob date,
  age integer,
  is_admin boolean default false not null,
  handle text,
  bio text,
  followers_count integer default 0 not null,
  following_count integer default 0 not null,
  constraint profiles_pkey PRIMARY KEY (id),
  constraint profiles_bio_length_chk CHECK (((bio IS NULL) OR (char_length(bio) <= 280))),
  constraint profiles_handle_format_chk CHECK (((handle IS NULL) OR (handle ~ '^[a-z0-9_-]{3,30}$'::text))),
  constraint profiles_role_check CHECK ((role = ANY (ARRAY['traveler'::text, 'hostel'::text])))
);

create table public.rate_limits (
  id bigint default nextval('rate_limits_id_seq'::regclass) not null,
  user_id uuid not null,
  bucket text not null,
  created_at timestamp with time zone default now() not null,
  constraint rate_limits_pkey PRIMARY KEY (id)
);

alter sequence public.rate_limits_id_seq owned by public.rate_limits.id;

create table public.saved_places (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  pin_id uuid,
  title text not null,
  note text,
  category text,
  lat double precision not null,
  lng double precision not null,
  city text,
  country text,
  source text not null,
  source_url text,
  source_author text,
  visited boolean default false not null,
  created_at timestamp with time zone default now() not null,
  constraint saved_places_pkey PRIMARY KEY (id),
  constraint saved_places_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'tiktok'::text, 'pinterest'::text, 'instagram'::text, 'community_pin'::text, 'itinerary'::text])))
);

-- ── Foreign keys ───────────────────────────────────────────────────────────
alter table public.follows add constraint follows_followee_id_fkey FOREIGN KEY (followee_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.follows add constraint follows_follower_id_fkey FOREIGN KEY (follower_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.itineraries add constraint itineraries_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.itinerary_cache add constraint itinerary_cache_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.itinerary_places add constraint itinerary_places_itinerary_id_fkey FOREIGN KEY (itinerary_id) REFERENCES public.itineraries(id) ON DELETE CASCADE;
alter table public.notifications add constraint notifications_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.notifications add constraint notifications_pin_id_fkey FOREIGN KEY (pin_id) REFERENCES public.pins(id) ON DELETE CASCADE;
alter table public.notifications add constraint notifications_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.pin_bookmarks add constraint pin_bookmarks_pin_id_fkey FOREIGN KEY (pin_id) REFERENCES public.pins(id) ON DELETE CASCADE;
alter table public.pin_bookmarks add constraint pin_bookmarks_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.pin_comments add constraint pin_comments_pin_id_fkey FOREIGN KEY (pin_id) REFERENCES public.pins(id) ON DELETE CASCADE;
alter table public.pin_comments add constraint pin_comments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.pin_reactions add constraint pin_reactions_pin_id_fkey FOREIGN KEY (pin_id) REFERENCES public.pins(id) ON DELETE CASCADE;
alter table public.pin_reactions add constraint pin_reactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.pin_reports add constraint pin_reports_pin_id_fkey FOREIGN KEY (pin_id) REFERENCES public.pins(id) ON DELETE CASCADE;
alter table public.pin_reports add constraint pin_reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.pins add constraint pins_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table public.profiles add constraint profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.rate_limits add constraint rate_limits_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.saved_places add constraint saved_places_pin_id_fkey FOREIGN KEY (pin_id) REFERENCES public.pins(id) ON DELETE SET NULL;
alter table public.saved_places add constraint saved_places_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- ── Indexes ────────────────────────────────────────────────────────────────
CREATE INDEX follows_followee_id_idx ON public.follows USING btree (followee_id);
CREATE INDEX follows_follower_id_idx ON public.follows USING btree (follower_id);
CREATE INDEX geocode_cache_created_at_idx ON public.geocode_cache USING btree (created_at);
CREATE INDEX idx_itineraries_created_at ON public.itineraries USING btree (created_at DESC);
CREATE INDEX idx_itineraries_user_id ON public.itineraries USING btree (user_id);
CREATE INDEX itineraries_is_public_idx ON public.itineraries USING btree (is_public) WHERE (is_public = true);
CREATE INDEX itinerary_cache_created_at_idx ON public.itinerary_cache USING btree (created_at);
CREATE INDEX idx_itinerary_places_itinerary_id ON public.itinerary_places USING btree (itinerary_id);
CREATE INDEX notifications_recipient_recent_idx ON public.notifications USING btree (recipient_id, created_at DESC);
CREATE INDEX notifications_recipient_unread_idx ON public.notifications USING btree (recipient_id) WHERE (read_at IS NULL);
CREATE INDEX idx_pin_bookmarks_pin_id ON public.pin_bookmarks USING btree (pin_id);
CREATE INDEX idx_pin_bookmarks_user_id ON public.pin_bookmarks USING btree (user_id);
CREATE INDEX pin_comments_pin_id_idx ON public.pin_comments USING btree (pin_id, created_at);
CREATE INDEX pin_comments_user_id_idx ON public.pin_comments USING btree (user_id);
CREATE INDEX pin_reactions_pin_id_idx ON public.pin_reactions USING btree (pin_id);
CREATE INDEX pin_reactions_user_id_idx ON public.pin_reactions USING btree (user_id);
CREATE INDEX pin_reports_pin_id_idx ON public.pin_reports USING btree (pin_id);
CREATE INDEX pins_category_idx ON public.pins USING btree (category);
CREATE INDEX pins_created_at_idx ON public.pins USING btree (created_at DESC);
CREATE INDEX pins_created_by_idx ON public.pins USING btree (created_by);
CREATE INDEX pins_is_hidden_idx ON public.pins USING btree (is_hidden) WHERE (is_hidden = false);
CREATE INDEX pins_lat_lng_idx ON public.pins USING btree (lat, lng);
CREATE UNIQUE INDEX profiles_handle_unique_idx ON public.profiles USING btree (handle) WHERE (handle IS NOT NULL);
CREATE INDEX profiles_role_idx ON public.profiles USING btree (role);
CREATE UNIQUE INDEX profiles_username_key ON public.profiles USING btree (username);
CREATE INDEX idx_rate_limits_user_bucket_time ON public.rate_limits USING btree (user_id, bucket, created_at DESC);
CREATE INDEX saved_places_lat_lng_idx ON public.saved_places USING btree (lat, lng);
CREATE INDEX saved_places_user_created_idx ON public.saved_places USING btree (user_id, created_at DESC);
CREATE INDEX saved_places_user_visited_idx ON public.saved_places USING btree (user_id, visited);

-- ── Views ──────────────────────────────────────────────────────────────────
create or replace view public.pin_reaction_counts with (security_invoker=true) as
 SELECT pin_id,
    count(*) FILTER (WHERE kind = 'like'::text) AS likes_count,
    count(*) FILTER (WHERE kind = 'dislike'::text) AS dislikes_count
   FROM public.pin_reactions
  GROUP BY pin_id;

-- ── Functions ──────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_auto_hide_pin_on_reports()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_threshold CONSTANT integer := 3;
BEGIN
  UPDATE pins
  SET is_hidden = true
  WHERE id = NEW.pin_id
    AND report_count >= v_threshold
    AND is_hidden = false;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_decrement_comment_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ BEGIN UPDATE pins SET comment_count = GREATEST(comment_count - 1, 0) WHERE id = OLD.pin_id; RETURN OLD; END; $function$;

CREATE OR REPLACE FUNCTION public.fn_decrement_follow_counts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE profiles SET followers_count = GREATEST(followers_count - 1, 0) WHERE id = OLD.followee_id;
  UPDATE profiles SET following_count = GREATEST(following_count - 1, 0) WHERE id = OLD.follower_id;
  RETURN OLD;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_decrement_report_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE pins SET report_count = GREATEST(report_count - 1, 0) WHERE id = OLD.pin_id;
  RETURN OLD;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_increment_comment_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ BEGIN UPDATE pins SET comment_count = comment_count + 1 WHERE id = NEW.pin_id; RETURN NEW; END; $function$;

CREATE OR REPLACE FUNCTION public.fn_increment_follow_counts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE profiles SET followers_count = followers_count + 1 WHERE id = NEW.followee_id;
  UPDATE profiles SET following_count = following_count + 1 WHERE id = NEW.follower_id;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_increment_report_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE pins SET report_count = report_count + 1 WHERE id = NEW.pin_id;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_notify_follow()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1 FROM notifications
    WHERE recipient_id = NEW.followee_id
      AND actor_id = NEW.follower_id
      AND kind = 'follow'
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO notifications (recipient_id, actor_id, kind)
    VALUES (NEW.followee_id, NEW.follower_id, 'follow');
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_notify_pin_bookmark()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_author_id uuid;
BEGIN
  SELECT created_by INTO v_author_id FROM pins WHERE id = NEW.pin_id;
  IF v_author_id IS NULL OR v_author_id = NEW.user_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM notifications
    WHERE recipient_id = v_author_id
      AND actor_id = NEW.user_id
      AND kind = 'bookmark'
      AND pin_id = NEW.pin_id
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO notifications (recipient_id, actor_id, kind, pin_id)
    VALUES (v_author_id, NEW.user_id, 'bookmark', NEW.pin_id);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_notify_pin_comment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_author_id uuid;
BEGIN
  SELECT created_by INTO v_author_id FROM pins WHERE id = NEW.pin_id;
  IF v_author_id IS NULL OR v_author_id = NEW.user_id THEN RETURN NEW; END IF;
  INSERT INTO notifications (recipient_id, actor_id, kind, pin_id) VALUES (v_author_id, NEW.user_id, 'comment', NEW.pin_id);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_notify_pin_like()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_author_id uuid;
BEGIN
  IF NEW.kind <> 'like' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.kind = 'like' THEN
    RETURN NEW; -- already a like, no transition
  END IF;

  SELECT created_by INTO v_author_id FROM pins WHERE id = NEW.pin_id;
  IF v_author_id IS NULL OR v_author_id = NEW.user_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM notifications
    WHERE recipient_id = v_author_id
      AND actor_id = NEW.user_id
      AND kind = 'like'
      AND pin_id = NEW.pin_id
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO notifications (recipient_id, actor_id, kind, pin_id)
    VALUES (v_author_id, NEW.user_id, 'like', NEW.pin_id);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.profiles (id, first_name, last_name, username, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'first_name', ''),
    coalesce(new.raw_user_meta_data->>'last_name', ''),
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    'traveler'
  )
  on conflict (id) do nothing;

  return new;
end;
$function$;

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

CREATE OR REPLACE FUNCTION public.update_pin_bookmark_count()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE pins SET bookmark_count = bookmark_count + 1 WHERE id = NEW.pin_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE pins SET bookmark_count = bookmark_count - 1 WHERE id = OLD.pin_id;
  END IF;
  RETURN NULL;
END;
$function$;

-- ── Triggers ───────────────────────────────────────────────────────────────
CREATE TRIGGER trg_follows_delete AFTER DELETE ON public.follows FOR EACH ROW EXECUTE FUNCTION public.fn_decrement_follow_counts();
CREATE TRIGGER trg_follows_insert AFTER INSERT ON public.follows FOR EACH ROW EXECUTE FUNCTION public.fn_increment_follow_counts();
CREATE TRIGGER trg_notify_follow AFTER INSERT ON public.follows FOR EACH ROW EXECUTE FUNCTION public.fn_notify_follow();
CREATE TRIGGER pin_bookmarks_trigger AFTER INSERT OR DELETE ON public.pin_bookmarks FOR EACH ROW EXECUTE FUNCTION public.update_pin_bookmark_count();
CREATE TRIGGER trg_notify_pin_bookmark AFTER INSERT ON public.pin_bookmarks FOR EACH ROW EXECUTE FUNCTION public.fn_notify_pin_bookmark();
CREATE TRIGGER trg_notify_pin_comment AFTER INSERT ON public.pin_comments FOR EACH ROW EXECUTE FUNCTION public.fn_notify_pin_comment();
CREATE TRIGGER trg_pin_comments_delete AFTER DELETE ON public.pin_comments FOR EACH ROW EXECUTE FUNCTION public.fn_decrement_comment_count();
CREATE TRIGGER trg_pin_comments_insert AFTER INSERT ON public.pin_comments FOR EACH ROW EXECUTE FUNCTION public.fn_increment_comment_count();
CREATE TRIGGER trg_notify_pin_like AFTER INSERT OR UPDATE ON public.pin_reactions FOR EACH ROW EXECUTE FUNCTION public.fn_notify_pin_like();
CREATE TRIGGER trg_auto_hide_pin AFTER INSERT ON public.pin_reports FOR EACH ROW EXECUTE FUNCTION public.fn_auto_hide_pin_on_reports();
CREATE TRIGGER trg_pin_reports_delete AFTER DELETE ON public.pin_reports FOR EACH ROW EXECUTE FUNCTION public.fn_decrement_report_count();
CREATE TRIGGER trg_pin_reports_insert AFTER INSERT ON public.pin_reports FOR EACH ROW EXECUTE FUNCTION public.fn_increment_report_count();
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

create event trigger ensure_rls on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function public.rls_auto_enable();

-- ── Row level security ─────────────────────────────────────────────────────
alter table public.follows enable row level security;
alter table public.geocode_cache enable row level security;
alter table public.itineraries enable row level security;
alter table public.itinerary_cache enable row level security;
alter table public.itinerary_places enable row level security;
alter table public.notifications enable row level security;
alter table public.pin_bookmarks enable row level security;
alter table public.pin_comments enable row level security;
alter table public.pin_likes enable row level security;
alter table public.pin_reactions enable row level security;
alter table public.pin_reports enable row level security;
alter table public.pins enable row level security;
alter table public.profiles enable row level security;
alter table public.rate_limits enable row level security;
alter table public.saved_places enable row level security;

-- ── Policies: public schema ────────────────────────────────────────────────
create policy follows_delete_own on public.follows as permissive for delete to authenticated
  using ((follower_id = auth.uid()));

create policy follows_insert_own on public.follows as permissive for insert to authenticated
  with check ((follower_id = auth.uid()));

create policy follows_select_all on public.follows as permissive for select to public
  using (true);

create policy service_role_only on public.geocode_cache as permissive for all to public
  using (false);

create policy "Users can delete own itineraries" on public.itineraries as permissive for delete to public
  using ((auth.uid() = user_id));

create policy "Users can insert own itineraries" on public.itineraries as permissive for insert to public
  with check ((auth.uid() = user_id));

create policy itineraries_select_own_or_public on public.itineraries as permissive for select to public
  using (((auth.uid() = user_id) OR (is_public = true)));

create policy owner_only on public.itinerary_cache as permissive for all to public
  using ((auth.uid() = user_id));

create policy "Users can view own itinerary places" on public.itinerary_places as permissive for select to public
  using ((EXISTS ( SELECT 1
   FROM public.itineraries
  WHERE ((itineraries.id = itinerary_places.itinerary_id) AND (itineraries.user_id = auth.uid())))));

create policy notifications_delete_own on public.notifications as permissive for delete to authenticated
  using ((recipient_id = auth.uid()));

create policy notifications_select_own on public.notifications as permissive for select to authenticated
  using ((recipient_id = auth.uid()));

create policy notifications_update_own on public.notifications as permissive for update to authenticated
  using ((recipient_id = auth.uid()))
  with check ((recipient_id = auth.uid()));

create policy "Authenticated users can view all bookmarks" on public.pin_bookmarks as permissive for select to authenticated
  using (true);

create policy "Users can delete their own bookmarks" on public.pin_bookmarks as permissive for delete to public
  using ((auth.uid() = user_id));

create policy "Users can insert their own bookmarks" on public.pin_bookmarks as permissive for insert to public
  with check ((auth.uid() = user_id));

create policy pin_comments_delete_own on public.pin_comments as permissive for delete to authenticated
  using ((user_id = auth.uid()));

create policy pin_comments_insert_own on public.pin_comments as permissive for insert to authenticated
  with check ((user_id = auth.uid()));

create policy pin_comments_select_all on public.pin_comments as permissive for select to public
  using (true);

create policy pin_comments_update_own on public.pin_comments as permissive for update to authenticated
  using ((user_id = auth.uid()))
  with check ((user_id = auth.uid()));

create policy "likes are readable by everyone" on public.pin_likes as permissive for select to public
  using (true);

create policy "users can like" on public.pin_likes as permissive for insert to authenticated
  with check ((auth.uid() = user_id));

create policy "users can unlike" on public.pin_likes as permissive for delete to authenticated
  using ((auth.uid() = user_id));

create policy reactions_delete_own on public.pin_reactions as permissive for delete to authenticated
  using ((auth.uid() = user_id));

create policy reactions_insert_own on public.pin_reactions as permissive for insert to authenticated
  with check ((auth.uid() = user_id));

create policy reactions_select_auth on public.pin_reactions as permissive for select to authenticated
  using (true);

create policy reactions_update_own on public.pin_reactions as permissive for update to authenticated
  using ((auth.uid() = user_id))
  with check ((auth.uid() = user_id));

create policy pin_reports_insert_own on public.pin_reports as permissive for insert to authenticated
  with check ((reporter_id = auth.uid()));

create policy pin_reports_select_own_or_admin on public.pin_reports as permissive for select to authenticated
  using (((reporter_id = auth.uid()) OR (EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.is_admin = true))))));

create policy pins_delete_own on public.pins as permissive for delete to authenticated
  using ((auth.uid() = created_by));

create policy pins_insert_own on public.pins as permissive for insert to authenticated
  with check ((auth.uid() = created_by));

create policy pins_select_auth on public.pins as permissive for select to authenticated
  using (true);

create policy pins_update_own on public.pins as permissive for update to authenticated
  using ((auth.uid() = created_by))
  with check ((auth.uid() = created_by));

create policy profiles_insert_own on public.profiles as permissive for insert to authenticated
  with check ((auth.uid() = id));

create policy profiles_select_own on public.profiles as permissive for select to authenticated
  using ((auth.uid() = id));

create policy profiles_select_public on public.profiles as permissive for select to public
  using (true);

create policy profiles_update_own on public.profiles as permissive for update to authenticated
  using ((auth.uid() = id))
  with check ((auth.uid() = id));

create policy "Users manage their own saved places" on public.saved_places as permissive for all to public
  using ((auth.uid() = user_id))
  with check ((auth.uid() = user_id));

-- ── Storage ────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', true, 52428800, '{image/*}') on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('pin-images', 'pin-images', true, 52428800, '{image/*}') on conflict (id) do nothing;

create policy "Allow authenticated uploads" on storage.objects as permissive for insert to authenticated
  with check ((bucket_id = 'pin-images'::text));

create policy "Public read" on storage.objects as permissive for select to public
  using ((bucket_id = 'pin-images'::text));

create policy "avatars read" on storage.objects as permissive for select to public
  using ((bucket_id = 'avatars'::text));

create policy "avatars update" on storage.objects as permissive for update to authenticated
  using ((bucket_id = 'avatars'::text));

create policy "avatars upload" on storage.objects as permissive for insert to authenticated
  with check ((bucket_id = 'avatars'::text));
