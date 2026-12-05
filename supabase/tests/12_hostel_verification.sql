-- Batch 13: only an approved application makes an account a hostel.
begin;
select plan(11);

select tests.create_user('gus') as gus \gset
select tests.create_user('hal') as hal \gset

select tests.as_user(:'gus');
select throws_ok($$ update public.profiles set role = 'hostel' where id = auth.uid() $$,
  '42501', null, 'a traveler cannot make themselves a hostel');
select throws_ok($$ update public.profiles set hostel_name = 'Fake Inn' where id = auth.uid() $$,
  '42501', null, 'or set a hostel name');
select throws_ok($$ update public.profiles set hostel_verified_at = now() where id = auth.uid() $$,
  '42501', null, 'or mark themselves verified');
select lives_ok($$ update public.profiles set bio = 'hi' where id = auth.uid() $$, 'other profile edits still work');
select lives_ok($$ insert into public.hostel_applications (hostel_name, city, website_url)
  values ('Gus Hostel', 'Lisbon', 'https://gushostel.example') $$, 'a traveler can apply');
select throws_ok($$ insert into public.hostel_applications (hostel_name, city, website_url)
  values ('Gus Hostel', 'Lisbon', 'https://gushostel.example') $$, '23505', null, 'one open application at a time');
select throws_ok($$ insert into public.hostel_applications (hostel_name, city, website_url, status)
  values ('Gus Two', 'Lisbon', 'https://gus2.example', 'approved') $$, '42501', null, 'nobody can approve their own application');
reset role;

select tests.as_user(:'hal');
select is((select count(*)::int from public.hostel_applications), 0, 'applications are private to the applicant');
reset role;

-- Admin approval (service role, as /api/admin/action does).
update public.hostel_applications set status = 'approved', reviewed_at = now() where user_id = :'gus';
update public.profiles set role = 'hostel', hostel_name = 'Gus Hostel', hostel_verified_at = now() where id = :'gus';

select tests.as_user(:'gus');
select lives_ok($$ update public.profiles set hostel_name = 'Gus Hostel Lisbon' where id = auth.uid() $$,
  'an approved hostel can rename itself');
select throws_ok($$ update public.profiles set hostel_name = 'X' where id = auth.uid() $$,
  '23514', null, 'but not to a one-letter name');
reset role;

select tests.as_anon();
select is((select hostel_verified_at is not null from public.profiles where id = :'gus'), true, 'anyone can see the hostel is verified');
reset role;

select * from finish();
rollback;
