-- Batch 3 of the road-to-5/5 plan: better pins.
--
-- 1. Four more categories: cafe, viewpoint, nature, stay (10 in all). The
--    app's list lives in src/features/pins/categories.ts.
-- 2. Two optional fields the author fills in: address (or how to find it)
--    and best_time ("sunset", "weekday mornings"). Both are public, like the
--    rest of a pin, and length-limited.
-- Authors can already edit their own pins (pins_update_own); trg_pins_guard
-- keeps the author, counters and visibility out of their reach.

alter table public.pins drop constraint if exists pins_category_check;
alter table public.pins add constraint pins_category_check check (
  category = any (array[
    'food', 'cafe', 'nightlife', 'sight', 'viewpoint',
    'nature', 'beach', 'shop', 'stay', 'other'
  ])
);

alter table public.pins
  add column if not exists address text,
  add column if not exists best_time text;

alter table public.pins drop constraint if exists pins_address_length;
alter table public.pins add constraint pins_address_length
  check (address is null or char_length(address) <= 200);
alter table public.pins drop constraint if exists pins_best_time_length;
alter table public.pins add constraint pins_best_time_length
  check (best_time is null or char_length(best_time) <= 120);
