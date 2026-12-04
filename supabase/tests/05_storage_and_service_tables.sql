-- F27: Storage owner checks and the tables only the server may touch.
begin;
select plan(10);

select tests.create_user('alice') as alice \gset
select tests.create_user('bob') as bob \gset

select tests.as_user(:'alice');
select lives_ok(format($$ insert into storage.objects (bucket_id, name) values ('avatars', %L) $$, :'alice' || '.png'),
  'you can upload your own avatar');
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('avatars', %L) $$, :'bob' || '.png'),
  '42501', null, 'you cannot upload someone else''s avatar');
select lives_ok(format($$ insert into storage.objects (bucket_id, name) values ('pin-images', %L) $$, :'alice' || '/1.jpg'),
  'you can upload pin images into your own folder');
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('pin-images', %L) $$, :'bob' || '/1.jpg'),
  '42501', null, 'you cannot upload into someone else''s folder');
reset role;

insert into storage.objects (bucket_id, name) values ('avatars', :'bob' || '.jpg');
select tests.as_user(:'alice');
update storage.objects set name = :'alice' || '.jpg' where name = :'bob' || '.jpg';
reset role;
select is((select count(*)::int from storage.objects where name = :'bob' || '.jpg'), 1,
  'you cannot overwrite someone else''s avatar');

insert into public.geocode_cache (place_key, lat, lng) values ('lisbon', 38.7, -9.1);
insert into public.rate_limits (user_id, bucket) values (:'alice', 'itinerary');
select tests.as_user(:'alice');
select is((select count(*)::int from public.geocode_cache), 0, 'clients cannot read the geocode cache');
select throws_ok($$ insert into public.geocode_cache (place_key, lat, lng) values ('x', 0, 0) $$,
  '42501', null, 'clients cannot write the geocode cache');
select is((select count(*)::int from public.rate_limits), 0, 'clients cannot read rate limits, even their own');
delete from public.rate_limits;
reset role;
select is((select count(*)::int from public.rate_limits), 1, 'clients cannot clear their rate limits');

select tests.as_anon();
select is((select count(*)::int from storage.objects where bucket_id = 'avatars'), 2,
  'avatars are publicly readable');
reset role;

select * from finish();
rollback;
