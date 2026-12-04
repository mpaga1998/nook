-- F27: profiles. Public columns readable by everyone, private columns only
-- through get_my_profile(), own row writable, guarded columns never.
begin;
select plan(12);

select tests.create_user('alice') as alice \gset
select tests.create_user('bob') as bob \gset
update public.profiles set dob = '1995-06-01', first_name = 'Alice' where id = :'alice';

-- Signed out
select tests.as_anon();
select is((select username from public.profiles where id = :'alice'), 'alice',
  'anon reads public profile columns');
select throws_ok($$ select dob from public.profiles $$, '42501', null,
  'anon cannot read dob');
select throws_ok($$ select * from public.get_my_profile() $$, '42501', null,
  'anon cannot call get_my_profile()');
reset role;

-- Signed in as alice
select tests.as_user(:'alice');
select throws_ok($$ select first_name from public.profiles $$, '42501', null,
  'private columns are not readable even on your own row');
select is((select first_name from public.get_my_profile()), 'Alice',
  'get_my_profile() returns your private fields');
select is((select age from public.profiles where id = :'alice') > 0, true,
  'age is derived from dob');
select lives_ok($$ update public.profiles set bio = 'hi' where id = auth.uid() $$,
  'you can update your own bio');
update public.profiles set bio = 'hacked' where id = :'bob';
select throws_ok($$ update public.profiles set is_admin = true where id = auth.uid() $$, '42501', null,
  'you cannot make yourself admin');
select throws_ok($$ update public.profiles set followers_count = 999 where id = auth.uid() $$, '42501', null,
  'you cannot set your follower count');
select throws_ok(
  format($$ insert into public.profiles (id, username) values (%L, 'mallory') $$, gen_random_uuid()),
  '42501', null, 'you cannot create a profile for another id');
select is(public.is_admin(), false, 'is_admin() is false for a normal user');
reset role;

select is((select bio from public.profiles where id = :'bob'), null,
  'updating someone else''s profile changes nothing');

select * from finish();
rollback;
