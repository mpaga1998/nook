-- Owners could not update their itineraries: the table had INSERT, SELECT
-- and DELETE policies but no UPDATE policy, so the "make public / private"
-- switch on a saved itinerary (setItineraryPublic in
-- src/features/profile/publicProfileApi.ts) matched 0 rows and silently did
-- nothing while the UI reported success. Found by the F27 RLS tests.

create policy itineraries_update_own on public.itineraries
  as permissive for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
