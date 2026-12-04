-- F27: pins. Everyone reads visible pins; hidden (moderated) pins are visible
-- only to their author and admins; authors write only their own pins and
-- cannot touch the moderation columns or counters.
begin;
select plan(21);

select tests.create_user('alice') as alice \gset
select tests.create_user('bob') as bob \gset
select tests.create_user('carol') as carol \gset
insert into public.pins (id, created_by, title, category, lat, lng)
values ('00000000-0000-4000-8000-00000000a001', :'alice', 'Alice cafe', 'food', 41.39, 2.17),
       ('00000000-0000-4000-8000-00000000b001', :'bob', 'Bob bar', 'nightlife', 41.4, 2.18);
insert into public.pins (id, created_by, title, category, lat, lng, is_hidden)
values ('00000000-0000-4000-8000-00000000b002', :'bob', 'Bob hidden', 'other', 41.4, 2.18, true);
insert into public.pin_comments (pin_id, user_id, body)
values ('00000000-0000-4000-8000-00000000b002', :'bob', 'On a hidden pin');

select tests.as_user(:'alice');
select is((select count(*)::int from public.pins where id in
  ('00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000b001')), 2,
  'signed-in users read pins');
select lives_ok(
  format($$ insert into public.pins (created_by, title, category, lat, lng) values (%L, 'New', 'sight', 1, 1) $$, :'alice'),
  'you can create a pin as yourself');
select throws_ok(
  format($$ insert into public.pins (created_by, title, category, lat, lng) values (%L, 'Forged', 'sight', 1, 1) $$, :'bob'),
  '42501', null, 'you cannot create a pin as someone else');
select lives_ok($$ update public.pins set title = 'Alice cafe 2' where id = '00000000-0000-4000-8000-00000000a001' $$,
  'you can edit your own pin');
update public.pins set title = 'pwned' where id = '00000000-0000-4000-8000-00000000b001';
delete from public.pins where id = '00000000-0000-4000-8000-00000000b001';
select throws_ok(
  $$ update public.pins set created_by = '00000000-0000-4000-8000-0000000000ff' where id = '00000000-0000-4000-8000-00000000a001' $$,
  null, null, 'you cannot hand your pin to another user id');

-- Hidden pins
select is((select count(*)::int from public.pins where id = '00000000-0000-4000-8000-00000000b002'), 0,
  'other users'' hidden pins are not readable');
select is((select count(*)::int from public.pins where is_hidden and created_by <> auth.uid()), 0,
  'no hidden pins of others are readable');
select is((select count(*)::int from public.pin_comments where pin_id = '00000000-0000-4000-8000-00000000b002'), 0,
  'comments on hidden pins are not readable');

-- New pins start clean, whatever the client sends
insert into public.pins (id, created_by, title, category, lat, lng, is_hidden, report_count, bookmark_count, comment_count)
values ('00000000-0000-4000-8000-00000000a002', :'alice', 'Sneaky', 'sight', 1, 1, true, 99, 99, 99);
select is((select row(is_hidden, report_count, bookmark_count, comment_count)::text from public.pins
  where id = '00000000-0000-4000-8000-00000000a002'), '(f,0,0,0)',
  'a new pin starts visible with zero counters');
select throws_ok($$ update public.pins set bookmark_count = 500 where id = '00000000-0000-4000-8000-00000000a001' $$,
  '42501', null, 'authors cannot set their own counters');
select throws_ok($$ update public.pins set is_hidden = true where id = '00000000-0000-4000-8000-00000000a001' $$,
  '42501', null, 'authors cannot change is_hidden themselves');
reset role;

select tests.as_user(:'bob');
select is((select count(*)::int from public.pins where id = '00000000-0000-4000-8000-00000000b002'), 1,
  'authors still read their own hidden pin');
select is((select count(*)::int from public.pin_comments where pin_id = '00000000-0000-4000-8000-00000000b002'), 1,
  'authors still read comments on their own hidden pin');
reset role;

update public.profiles set is_admin = true where id = :'carol';
select tests.as_user(:'carol');
select is((select count(*)::int from public.pins where id = '00000000-0000-4000-8000-00000000b002'), 1,
  'admins read hidden pins');
reset role;

-- Moderation sticks: authors cannot unhide or reset reports
update public.pins set is_hidden = true, report_count = 3 where id = '00000000-0000-4000-8000-00000000a001';
select tests.as_user(:'alice');
select throws_ok($$ update public.pins set is_hidden = false, report_count = 0 where id = '00000000-0000-4000-8000-00000000a001' $$,
  '42501', null, 'authors cannot unhide a pin that moderation hid');
select throws_ok($$ update public.pins set report_count = 0 where id = '00000000-0000-4000-8000-00000000a001' $$,
  '42501', null, 'authors cannot reset the report count');
select lives_ok($$ update public.pins set title = 'Still mine' where id = '00000000-0000-4000-8000-00000000a001' $$,
  'authors can still edit the content of a hidden pin');
reset role;

select is((select title from public.pins where id = '00000000-0000-4000-8000-00000000b001'), 'Bob bar',
  'editing or deleting someone else''s pin changes nothing');

-- Server-side moderation (service role, used by /api/admin/action) still works
set local role service_role;
select lives_ok($$ update public.pins set is_hidden = false where id = '00000000-0000-4000-8000-00000000a001' $$,
  'the admin API can restore a hidden pin');
reset role;

-- Signed out (public profile pages)
select tests.as_anon();
select is((select count(*)::int from public.pins where id = '00000000-0000-4000-8000-00000000b001'), 1,
  'signed-out visitors read visible pins');
select is((select count(*)::int from public.pins where is_hidden), 0,
  'signed-out visitors cannot read hidden pins');
reset role;

select * from finish();
rollback;
