-- Batch 10: trip lists are private and only hold their owner's places.
begin;
select plan(8);

select tests.create_user('ana') as ana \gset
select tests.create_user('ben') as ben \gset

select tests.as_user(:'ana');
insert into public.trip_lists (name) values ('Lisbon, March');
insert into public.saved_places (user_id, title, lat, lng, source)
  values (auth.uid(), 'Miradouro da Graça', 38.716, -9.131, 'manual');
select lives_ok(
  $$ update public.saved_places set list_id = (select id from public.trip_lists where name = 'Lisbon, March')
     where title = 'Miradouro da Graça' $$,
  'a place can go into its owner''s list');
select throws_ok(
  $$ insert into public.trip_lists (name) values ('lisbon, march ') $$,
  '23505', null, 'list names are unique per person, ignoring case and spaces');
select throws_ok(
  $$ insert into public.trip_lists (name) values ('   ') $$,
  '23514', null, 'a list needs a name');
reset role;
select id as ana_list from public.trip_lists where name = 'Lisbon, March' \gset

select tests.as_user(:'ben');
select is((select count(*)::int from public.trip_lists), 0, 'someone else cannot see the list');
insert into public.saved_places (user_id, title, lat, lng, source)
  values (auth.uid(), 'Time Out Market', 38.707, -9.146, 'manual');
select throws_ok(
  format($$ update public.saved_places set list_id = %L where title = 'Time Out Market' $$, :'ana_list'),
  '23503', null, 'nobody can put a place into someone else''s list');
update public.trip_lists set name = 'Hijacked';
delete from public.trip_lists;
reset role;
select is((select name from public.trip_lists), 'Lisbon, March', 'someone else cannot rename or delete the list');

select tests.as_user(:'ana');
delete from public.trip_lists where name = 'Lisbon, March';
select is((select list_id from public.saved_places where title = 'Miradouro da Graça'), null,
  'deleting a list keeps its places on My Map');
reset role;

set local role anon;
select throws_ok($$ select * from public.trip_lists $$, '42501', null, 'guests cannot read lists');
reset role;

select * from finish();
rollback;
