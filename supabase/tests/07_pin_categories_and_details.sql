-- Batch 3: new categories, address and best time, editing your own pin.
begin;
select plan(6);

select tests.create_user('pia') as pia \gset
select tests.create_user('rob') as rob \gset

select tests.as_user(:'pia');
select lives_ok(
  $$ insert into public.pins (created_by, title, category, lat, lng, address, best_time)
     values (auth.uid(), 'Kaffa Roastery', 'cafe', 60.16, 24.93, 'Pursimiehenkatu 29', 'Weekday mornings') $$,
  'a pin can use a new category with address and best time');
select throws_ok(
  $$ insert into public.pins (created_by, title, category, lat, lng) values (auth.uid(), 'X', 'museum', 0, 0) $$,
  '23514', null, 'unknown categories are rejected');
select throws_ok(
  format($$ insert into public.pins (created_by, title, category, lat, lng, best_time) values (auth.uid(), 'Y', 'nature', 0, 0, %L) $$, repeat('a', 121)),
  '23514', null, 'best_time is capped at 120 characters');
update public.pins set category = 'viewpoint', best_time = 'Sunset' where title = 'Kaffa Roastery';
select is((select best_time from public.pins where title = 'Kaffa Roastery'), 'Sunset',
  'the author can edit their pin');
reset role;

select tests.as_user(:'rob');
update public.pins set title = 'Hijacked' where title = 'Kaffa Roastery';
reset role;
select is((select count(*)::int from public.pins where title = 'Hijacked'), 0,
  'someone else cannot edit the pin');

select tests.as_user(:'pia');
select throws_ok(
  $$ update public.pins set bookmark_count = 99 where title = 'Kaffa Roastery' $$,
  '42501', null, 'editing still cannot touch counters');
reset role;

select * from finish();
rollback;
