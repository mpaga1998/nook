-- F27: itineraries, itinerary_places, itinerary_cache, saved_places.
begin;
select plan(17);

select tests.create_user('alice') as alice \gset
select tests.create_user('bob') as bob \gset
insert into public.itineraries (id, user_id, title, markdown_content, is_public) values
  ('00000000-0000-4000-8000-0000000017a1', :'alice', 'Alice private', '# a', false),
  ('00000000-0000-4000-8000-0000000017a2', :'alice', 'Alice public', '# b', true);
insert into public.itinerary_places (itinerary_id, day, name, type, lat, lng)
values ('00000000-0000-4000-8000-0000000017a1', 1, 'Belém', 'sight', 38.69, -9.2);
insert into public.itinerary_cache (trip_key, user_id, markdown) values ('k1', :'alice', '# cached');
insert into public.saved_places (user_id, title, lat, lng, source) values (:'alice', 'Alice spot', 1, 1, 'manual');

-- trip_plan: null for old trips, an object for new ones, never anything else.
select lives_ok($$ update public.itineraries set trip_plan = '{"version": 1}' where title = 'Alice public' $$, 'a trip can hold its plan');
select throws_ok($$ update public.itineraries set trip_plan = '[]' where title = 'Alice public' $$, '23514', null, 'a plan is an object');
select throws_ok($$ update public.itineraries set trip_plan = jsonb_build_object('x', repeat('a', 200001)) where title = 'Alice public' $$, '23514', null, 'a plan has a size limit');

-- Bob
select tests.as_user(:'bob');
select results_eq($$ select title from public.itineraries order by title $$, array['Alice public'],
  'other users see only public itineraries');
select is((select count(*)::int from public.itinerary_places), 0, 'you cannot read someone else''s itinerary places');
select is((select count(*)::int from public.itinerary_cache), 0, 'you cannot read someone else''s itinerary cache');
select is((select count(*)::int from public.saved_places), 0, 'you cannot read someone else''s saved places');
select throws_ok(
  format($$ insert into public.itineraries (user_id, title, markdown_content) values (%L, 'Forged', '#') $$, :'alice'),
  '42501', null, 'you cannot save an itinerary as someone else');
select throws_ok(
  format($$ insert into public.saved_places (user_id, title, lat, lng, source) values (%L, 'Forged', 1, 1, 'manual') $$, :'alice'),
  '42501', null, 'you cannot save a place as someone else');
update public.itineraries set is_public = true where id = '00000000-0000-4000-8000-0000000017a1';
delete from public.itineraries where user_id = :'alice';
delete from public.saved_places where user_id = :'alice';
reset role;
select is((select count(*)::int from public.itineraries where user_id = :'alice' and not is_public), 1,
  'changing or deleting someone else''s itineraries changes nothing');
select is((select count(*)::int from public.saved_places where user_id = :'alice'), 1,
  'deleting someone else''s saved places changes nothing');

-- Alice
select tests.as_user(:'alice');
select is((select count(*)::int from public.itineraries), 2, 'you read all your own itineraries');
select is((select count(*)::int from public.itinerary_places), 1, 'you read your own itinerary places');
update public.itineraries set is_public = true where id = '00000000-0000-4000-8000-0000000017a1';
select is((select is_public from public.itineraries where id = '00000000-0000-4000-8000-0000000017a1'), true,
  'you can make your itinerary public (itineraries_update_own)');
select throws_ok(
  format($$ update public.itineraries set user_id = %L where id = '00000000-0000-4000-8000-0000000017a2' $$, :'bob'),
  '42501', null, 'you cannot hand your itinerary to someone else');
select is((select count(*)::int from public.saved_places), 1, 'you read your own saved places');
reset role;

-- Signed out
select tests.as_anon();
select results_eq($$ select title from public.itineraries order by title $$,
  array['Alice private', 'Alice public'],
  'signed-out visitors see only public itineraries (both are public now)');
reset role;

select * from finish();
rollback;
