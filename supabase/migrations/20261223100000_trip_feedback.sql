-- What travelers think of a planned day, and which places they swapped for
-- which. nook learns from both what a good day looks like. Private to their
-- owner, and gone with the trip or the account.

create table public.trip_day_ratings (
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  day smallint not null check (day between 1 and 366),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  rating text not null check (rating in ('loved', 'ok', 'bad')),
  created_at timestamptz not null default now(),
  primary key (itinerary_id, day)
);
create index trip_day_ratings_user_idx on public.trip_day_ratings (user_id);

create table public.trip_swaps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- Null for a trip that isn't saved yet.
  itinerary_id uuid references public.itineraries(id) on delete cascade,
  town text not null check (char_length(town) between 1 and 120),
  -- What it was for: a meal, or the kind of stop.
  slot text not null check (char_length(slot) between 1 and 20),
  from_place text not null check (char_length(from_place) between 1 and 120),
  to_place text not null check (char_length(to_place) between 1 and 120),
  source text not null check (source in ('pin', 'second', 'idea')),
  created_at timestamptz not null default now()
);
create index trip_swaps_user_idx on public.trip_swaps (user_id);
create index trip_swaps_itinerary_idx on public.trip_swaps (itinerary_id) where itinerary_id is not null;

alter table public.trip_day_ratings enable row level security;
alter table public.trip_swaps enable row level security;

-- Your own rows, about your own trips.
create policy trip_day_ratings_own on public.trip_day_ratings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.itineraries i where i.id = itinerary_id and i.user_id = (select auth.uid())));

create policy trip_swaps_own on public.trip_swaps
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and (itinerary_id is null
      or exists (select 1 from public.itineraries i where i.id = itinerary_id and i.user_id = (select auth.uid()))));

revoke all on public.trip_day_ratings, public.trip_swaps from anon, authenticated;
grant select, insert, update, delete on public.trip_day_ratings to authenticated;
grant select, insert, delete on public.trip_swaps to authenticated;
