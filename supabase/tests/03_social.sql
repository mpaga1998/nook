-- F27: comments, reactions, bookmarks, follows, notifications, reports.
begin;
select plan(26);

select tests.create_user('alice') as alice \gset
select tests.create_user('bob') as bob \gset
select tests.create_user('carol') as carol \gset
insert into public.pins (id, created_by, title, category, lat, lng)
values ('00000000-0000-4000-8000-00000000b001', :'bob', 'Bob bar', 'nightlife', 41.4, 2.18);
insert into public.pin_comments (id, pin_id, user_id, body)
values ('00000000-0000-4000-8000-0000000c0b01', '00000000-0000-4000-8000-00000000b001', :'bob', 'Mine');

-- Comments
select tests.as_user(:'alice');
select lives_ok(
  format($$ insert into public.pin_comments (pin_id, user_id, body) values ('00000000-0000-4000-8000-00000000b001', %L, 'Nice') $$, :'alice'),
  'you can comment as yourself');
select throws_ok(
  format($$ insert into public.pin_comments (pin_id, user_id, body) values ('00000000-0000-4000-8000-00000000b001', %L, 'Fake') $$, :'bob'),
  '42501', null, 'you cannot comment as someone else');
update public.pin_comments set body = 'edited' where id = '00000000-0000-4000-8000-0000000c0b01';
delete from public.pin_comments where id = '00000000-0000-4000-8000-0000000c0b01';

-- Reactions and bookmarks
select lives_ok(
  format($$ insert into public.pin_reactions (pin_id, user_id, kind) values ('00000000-0000-4000-8000-00000000b001', %L, 'like') $$, :'alice'),
  'you can react as yourself');
select throws_ok(
  format($$ insert into public.pin_reactions (pin_id, user_id, kind) values ('00000000-0000-4000-8000-00000000b001', %L, 'like') $$, :'carol'),
  '42501', null, 'you cannot react as someone else');
select lives_ok(
  format($$ insert into public.pin_bookmarks (pin_id, user_id) values ('00000000-0000-4000-8000-00000000b001', %L) $$, :'alice'),
  'you can bookmark as yourself');
select throws_ok(
  format($$ insert into public.pin_bookmarks (pin_id, user_id) values ('00000000-0000-4000-8000-00000000b001', %L) $$, :'carol'),
  '42501', null, 'you cannot bookmark as someone else');

select is((select count(*)::int from public.pin_bookmarks where user_id = auth.uid()), 1,
  'you read your own bookmarks');
reset role;
select tests.as_user(:'carol');
select is((select count(*)::int from public.pin_bookmarks), 0,
  'you cannot see who bookmarked what');
reset role;
select tests.as_user(:'bob');
select is((select count(*)::int from public.pin_bookmarks), 0,
  'pin authors cannot list who bookmarked their pin either');
reset role;
select is((select bookmark_count from public.pins where id = '00000000-0000-4000-8000-00000000b001'), 1,
  'the bookmark counter still updates');
select tests.as_user(:'alice');

-- Follows
select lives_ok(format($$ insert into public.follows (follower_id, followee_id) values (%L, %L) $$, :'alice', :'bob'),
  'you can follow someone');
select throws_ok(format($$ insert into public.follows (follower_id, followee_id) values (%L, %L) $$, :'carol', :'bob'),
  '42501', null, 'you cannot follow on someone else''s behalf');

-- Reports
select lives_ok(
  format($$ insert into public.pin_reports (pin_id, reporter_id, reason) values ('00000000-0000-4000-8000-00000000b001', %L, 'spam') $$, :'alice'),
  'you can report a pin as yourself');
select throws_ok(
  format($$ insert into public.pin_reports (pin_id, reporter_id, reason) values ('00000000-0000-4000-8000-00000000b001', %L, 'spam') $$, :'carol'),
  '42501', null, 'you cannot report as someone else');

-- Notifications: written only by triggers
select throws_ok(
  format($$ insert into public.notifications (recipient_id, actor_id, kind) values (%L, %L, 'like') $$, :'bob', :'alice'),
  '42501', null, 'clients cannot write notifications');
reset role;

select is((select body from public.pin_comments where id = '00000000-0000-4000-8000-0000000c0b01'), 'Mine',
  'editing or deleting someone else''s comment changes nothing');
select is((select count(*)::int from public.notifications where recipient_id = :'bob'), 4,
  'triggers notified the pin author of the comment, like, bookmark and follow');

-- Bob's view
select tests.as_user(:'bob');
select is((select count(*)::int from public.notifications), 4, 'you read your own notifications');
select lives_ok($$ update public.notifications set read_at = now() $$, 'you can mark them read');
select is((select count(*)::int from public.pin_reports), 0, 'you cannot see reports filed by others');
reset role;

select tests.as_user(:'carol');
select is((select count(*)::int from public.notifications), 0, 'you cannot read someone else''s notifications');
update public.notifications set read_at = null where recipient_id = :'bob';
delete from public.pin_reactions where user_id = :'alice';
delete from public.follows where follower_id = :'alice';
reset role;
select is((select count(*)::int from public.notifications where recipient_id = :'bob' and read_at is not null), 4,
  'touching someone else''s notifications changes nothing');
select is((select count(*)::int from public.pin_reactions where user_id = :'alice'), 1,
  'deleting someone else''s reaction changes nothing');
select is((select count(*)::int from public.follows where follower_id = :'alice'), 1,
  'deleting someone else''s follow changes nothing');

-- Admin sees every report
update public.profiles set is_admin = true where id = :'carol';
select tests.as_user(:'carol');
select is((select count(*)::int from public.pin_reports), 1, 'admins see every report');
reset role;

-- Signed out
select tests.as_anon();
select is((select count(*)::int from public.pin_comments), 2, 'signed-out visitors read comments');
reset role;

select * from finish();
rollback;
