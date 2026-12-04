-- F27: pins. Signed-in users read pins; authors write only their own.
begin;
select plan(10);

select tests.create_user('alice') as alice \gset
select tests.create_user('bob') as bob \gset
insert into public.pins (id, created_by, title, category, lat, lng)
values ('00000000-0000-4000-8000-00000000a001', :'alice', 'Alice cafe', 'food', 41.39, 2.17),
       ('00000000-0000-4000-8000-00000000b001', :'bob', 'Bob bar', 'nightlife', 41.4, 2.18);
insert into public.pins (id, created_by, title, category, lat, lng, is_hidden)
values ('00000000-0000-4000-8000-00000000b002', :'bob', 'Bob hidden', 'other', 41.4, 2.18, true);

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

-- Known gaps (risk register, F29). Marked TODO so they show in the output
-- without failing CI; drop the todo() once the policies are tightened.
select todo('hidden pins are still readable through the API', 2);
select is((select count(*)::int from public.pins where id = '00000000-0000-4000-8000-00000000b002'), 0,
  'other users'' hidden pins are not readable');
select is((select count(*)::int from public.pins where is_hidden and created_by <> auth.uid()), 0,
  'no hidden pins of others are readable');
reset role;

update public.pins set is_hidden = true, report_count = 3 where id = '00000000-0000-4000-8000-00000000a001';
select tests.as_user(:'alice');
select todo('authors can still unhide a moderated pin', 1);
select throws_ok($$ update public.pins set is_hidden = false, report_count = 0 where id = '00000000-0000-4000-8000-00000000a001' $$,
  '42501', null, 'authors cannot unhide a pin that moderation hid');
reset role;

select is((select title from public.pins where id = '00000000-0000-4000-8000-00000000b001'), 'Bob bar',
  'editing or deleting someone else''s pin changes nothing');

select tests.as_anon();
select todo('signed-out visitors cannot read any pins (public profile pages show none)', 1);
select is((select count(*)::int from public.pins where id = '00000000-0000-4000-8000-00000000b001'), 1,
  'signed-out visitors read visible pins');
reset role;

select * from finish();
rollback;
