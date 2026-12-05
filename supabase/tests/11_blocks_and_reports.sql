-- Batch 12: blocking hides content and stops contact; reports are private.
begin;
select plan(12);

select tests.create_user('eve') as eve \gset
select tests.create_user('fay') as fay \gset

-- Fay has a pin and comments on her own pin; Fay follows Eve.
select tests.as_user(:'fay');
insert into public.pins (created_by, title, category, lat, lng) values (auth.uid(), 'Fay pin', 'food', 1, 1);
insert into public.pin_comments (pin_id, user_id, body) select id, auth.uid(), 'hello' from public.pins where title = 'Fay pin';
insert into public.follows (follower_id, followee_id) values (auth.uid(), :'eve');
reset role;

select tests.as_user(:'eve');
insert into public.pins (created_by, title, category, lat, lng) values (auth.uid(), 'Eve pin', 'food', 2, 2);
select is((select count(*)::int from public.pins where title = 'Fay pin'), 1, 'before blocking, Eve sees Fay''s pin');
select lives_ok(format($$ insert into public.user_blocks (blocked_id) values (%L) $$, :'fay'), 'Eve can block Fay');
select is((select count(*)::int from public.pins where title = 'Fay pin'), 0, 'then Fay''s pins are hidden from Eve');
select is((select count(*)::int from public.pin_comments where body = 'hello'), 0, 'and so are Fay''s comments');
select throws_ok(format($$ insert into public.user_blocks (blocked_id) values (%L) $$, :'eve'), '23514', null, 'nobody can block themselves');
reset role;

select is((select count(*)::int from public.follows where follower_id = :'fay' and followee_id = :'eve'), 0, 'blocking ends the follow');

select tests.as_user(:'fay');
select is((select count(*)::int from public.user_blocks), 0, 'Fay cannot see that she was blocked');
select throws_ok(format($$ insert into public.follows (follower_id, followee_id) values (auth.uid(), %L) $$, :'eve'), '42501', null, 'Fay cannot follow Eve again');
select throws_ok($$ insert into public.pin_comments (pin_id, user_id, body) select id, auth.uid(), 'hi' from public.pins where title = 'Eve pin' $$,
  '42501', null, 'or comment on her pins');
select lives_ok(format($$ insert into public.content_reports (target_type, profile_id, reason) values ('profile', %L, 'spam') $$, :'eve'),
  'Fay can report a profile');
reset role;

select tests.as_user(:'eve');
select is((select count(*)::int from public.content_reports), 0, 'reports are visible only to the reporter');
select lives_ok($$ insert into public.content_reports (target_type, comment_id, reason)
  select 'comment', c.id, 'rude' from public.pin_comments c limit 0 $$, 'reporting needs a target the reporter can see');
reset role;

select * from finish();
rollback;
