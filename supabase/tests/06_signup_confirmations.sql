-- Batch 2 (lighter signup): 18+ and terms confirmations on profiles.
begin;
select plan(8);

-- Email signup passes the confirmations as metadata.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'eve@rls.test',
        '{"username":"eve","adult_confirmed":true,"terms_accepted":true}', now(), now());
-- Google sign-in: no confirmations, a full_name instead of first_name.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'gina@rls.test',
        '{"full_name":"Gina Rossi","name":"Gina Rossi"}', now(), now());

select isnt((select adult_confirmed_at from public.profiles where id = '11111111-1111-4111-8111-111111111111'), null,
  'email signup with adult_confirmed is stamped');
select is((select adult_confirmed_at from public.profiles where id = '22222222-2222-4222-8222-222222222222'), null,
  'Google signup starts unconfirmed');
select is((select first_name from public.profiles where id = '22222222-2222-4222-8222-222222222222'), 'Gina',
  'first name comes from the Google full_name');
select is((select username from public.profiles where id = '22222222-2222-4222-8222-222222222222'), 'gina',
  'username falls back to the email prefix');

select tests.as_user('22222222-2222-4222-8222-222222222222');
update public.profiles set adult_confirmed_at = '2001-01-01', terms_accepted_at = '2001-01-01' where id = auth.uid();
select is((select adult_confirmed_at > now() - interval '1 minute' from public.get_my_profile()), true,
  'a confirmation is stamped with now(), not the client''s time');
update public.profiles set adult_confirmed_at = null where id = auth.uid();
select isnt((select adult_confirmed_at from public.get_my_profile()), null,
  'a confirmation cannot be cleared');
select throws_ok($$ select adult_confirmed_at from public.profiles $$, '42501', null,
  'confirmations are private columns');
reset role;

select tests.as_anon();
select throws_ok($$ select terms_accepted_at from public.profiles $$, '42501', null,
  'anon cannot read confirmations');
reset role;

select * from finish();
rollback;
