-- Speed D (2026-12-21): two fixes from the Supabase performance advisor.
--
-- 1. auth_rls_initplan: these 29 policies called auth.uid() bare, so Postgres
--    re-evaluated it for every row a query touched. Wrapping it as
--    (select auth.uid()) lets the planner compute it once per query.
--    Each policy keeps its exact meaning, roles and command; only the
--    expression is rewritten. Generated from pg_policies on prod.
--
-- 2. unindexed_foreign_keys: six foreign keys had no covering index, which
--    makes joins on them and cascading deletes (e.g. deleting a pin or an
--    account) scan the whole child table.

-- 1. RLS: evaluate auth.uid() once per query -------------------------------

alter policy follows_delete_own on public.follows
  using ((follower_id = (select auth.uid())));

alter policy follows_insert_own on public.follows
  with check ((follower_id = (select auth.uid())));

alter policy "Users can delete own itineraries" on public.itineraries
  using (((select auth.uid()) = user_id));

alter policy "Users can insert own itineraries" on public.itineraries
  with check (((select auth.uid()) = user_id));

alter policy itineraries_select_own_or_public on public.itineraries
  using ((((select auth.uid()) = user_id) OR (is_public = true)));

alter policy owner_only on public.itinerary_cache
  using (((select auth.uid()) = user_id));

alter policy "Users can view own itinerary places" on public.itinerary_places
  using ((EXISTS ( SELECT 1
   FROM itineraries
  WHERE ((itineraries.id = itinerary_places.itinerary_id) AND (itineraries.user_id = (select auth.uid()))))));

alter policy notifications_delete_own on public.notifications
  using ((recipient_id = (select auth.uid())));

alter policy notifications_select_own on public.notifications
  using ((recipient_id = (select auth.uid())));

alter policy notifications_update_own on public.notifications
  using ((recipient_id = (select auth.uid())))
  with check ((recipient_id = (select auth.uid())));

alter policy "Users can delete their own bookmarks" on public.pin_bookmarks
  using (((select auth.uid()) = user_id));

alter policy "Users can insert their own bookmarks" on public.pin_bookmarks
  with check (((select auth.uid()) = user_id));

alter policy pin_comments_delete_own on public.pin_comments
  using ((user_id = (select auth.uid())));

alter policy pin_comments_insert_own on public.pin_comments
  with check ((user_id = (select auth.uid())));

alter policy pin_comments_update_own on public.pin_comments
  using ((user_id = (select auth.uid())))
  with check ((user_id = (select auth.uid())));

alter policy "users can like" on public.pin_likes
  with check (((select auth.uid()) = user_id));

alter policy "users can unlike" on public.pin_likes
  using (((select auth.uid()) = user_id));

alter policy reactions_delete_own on public.pin_reactions
  using (((select auth.uid()) = user_id));

alter policy reactions_insert_own on public.pin_reactions
  with check (((select auth.uid()) = user_id));

alter policy reactions_update_own on public.pin_reactions
  using (((select auth.uid()) = user_id))
  with check (((select auth.uid()) = user_id));

alter policy pin_reports_insert_own on public.pin_reports
  with check ((reporter_id = (select auth.uid())));

alter policy pin_reports_select_own_or_admin on public.pin_reports
  using (((reporter_id = (select auth.uid())) OR is_admin()));

alter policy pins_delete_own on public.pins
  using (((select auth.uid()) = created_by));

alter policy pins_insert_own on public.pins
  with check (((select auth.uid()) = created_by));

alter policy pins_update_own on public.pins
  using (((select auth.uid()) = created_by))
  with check (((select auth.uid()) = created_by));

alter policy profiles_insert_own on public.profiles
  with check (((select auth.uid()) = id));

alter policy profiles_select_own on public.profiles
  using (((select auth.uid()) = id));

alter policy profiles_update_own on public.profiles
  using (((select auth.uid()) = id))
  with check (((select auth.uid()) = id));

alter policy "Users manage their own saved places" on public.saved_places
  using (((select auth.uid()) = user_id))
  with check (((select auth.uid()) = user_id));

-- 2. Indexes for foreign keys ------------------------------------------------

create index if not exists content_reports_comment_id_idx on public.content_reports (comment_id);
create index if not exists content_reports_profile_id_idx on public.content_reports (profile_id);
create index if not exists notifications_actor_id_idx on public.notifications (actor_id);
create index if not exists notifications_pin_id_idx on public.notifications (pin_id);
create index if not exists pin_reports_reporter_id_idx on public.pin_reports (reporter_id);
create index if not exists saved_places_pin_id_idx on public.saved_places (pin_id);
