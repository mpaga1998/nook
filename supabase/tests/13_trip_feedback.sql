-- Day ratings and swaps are private, and only about your own trips.
begin;
select plan(10);

select tests.create_user('ana') as ana \gset
select tests.create_user('ben') as ben \gset

select tests.as_user(:'ana');
insert into public.itineraries (user_id, title, markdown_content, is_public) values (auth.uid(), 'Lisbon', '# Lisbon', true);
reset role;
select id as trip from public.itineraries where title = 'Lisbon' \gset

select tests.as_user(:'ana');
select lives_ok(format($$ insert into public.trip_day_ratings (itinerary_id, day, rating) values (%L, 1, 'ok') $$, :'trip'), 'you can rate a day of your own trip');
select lives_ok(format($$ insert into public.trip_day_ratings (itinerary_id, day, rating) values (%L, 1, 'loved')
  on conflict (itinerary_id, day) do update set rating = excluded.rating $$, :'trip'), 'and change your mind');
select throws_ok(format($$ insert into public.trip_day_ratings (itinerary_id, day, rating) values (%L, 2, 'meh') $$, :'trip'), '23514', null, 'only the three answers');
select lives_ok(format($$ insert into public.trip_swaps (itinerary_id, town, slot, from_place, to_place, source) values (%L, 'Lisbon', 'lunch', 'A', 'B', 'pin') $$, :'trip'), 'a swap is stored');
select lives_ok($$ insert into public.trip_swaps (town, slot, from_place, to_place, source) values ('Lisbon', 'lunch', 'A', 'B', 'idea') $$, 'also before the trip is saved');
reset role;

select tests.as_user(:'ben');
select is((select count(*)::int from public.trip_day_ratings) + (select count(*)::int from public.trip_swaps), 0, 'nobody else sees them, even on a public trip');
select throws_ok(format($$ insert into public.trip_day_ratings (itinerary_id, day, rating) values (%L, 3, 'bad') $$, :'trip'), '42501', null, 'nobody can rate someone else''s trip');
select throws_ok(format($$ insert into public.trip_swaps (itinerary_id, town, slot, from_place, to_place, source) values (%L, 'Lisbon', 'lunch', 'A', 'B', 'pin') $$, :'trip'), '42501', null, 'or add a swap to it');
reset role;

set local role anon;
select throws_ok($$ select * from public.trip_day_ratings $$, '42501', null, 'guests cannot read ratings');
reset role;

delete from public.itineraries where id = :'trip';
select is((select count(*)::int from public.trip_day_ratings) + (select count(*)::int from public.trip_swaps where itinerary_id is not null), 0, 'they go with the trip');

select * from finish();
rollback;
