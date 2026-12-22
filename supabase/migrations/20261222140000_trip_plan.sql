-- Trips are saved as data next to their text, so the app can show them as cards.
-- Trips saved before this keep a null trip_plan and still open as text.

alter table public.itineraries add column if not exists trip_plan jsonb;
alter table public.itinerary_cache add column if not exists trip_plan jsonb;

alter table public.itineraries drop constraint if exists itineraries_trip_plan_shape;
alter table public.itineraries add constraint itineraries_trip_plan_shape
  check (trip_plan is null or (jsonb_typeof(trip_plan) = 'object' and octet_length(trip_plan::text) < 200000));
