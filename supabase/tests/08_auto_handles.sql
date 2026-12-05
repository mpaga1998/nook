-- Batch 6: every account gets a unique, valid handle.
begin;
select plan(7);

create function pg_temp.signup(email text, uname text) returns uuid language plpgsql as $$
declare uid uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          email, jsonb_build_object('username', uname), now(), now());
  return uid;
end $$;

select pg_temp.signup('ana1@rls.test', 'Ana Silva') as a1 \gset
select pg_temp.signup('ana2@rls.test', 'ana.silva') as a2 \gset
select pg_temp.signup('ana3@rls.test', 'Ana Silva') as a4 \gset
select pg_temp.signup('me@rls.test', 'me') as a3 \gset

select is((select handle from public.profiles where id = :'a1'), 'anasilva',
  'handle is the username, lowercased and cleaned');
select matches((select handle from public.profiles where id = :'a2'), '^anasilva-[0-9a-f]{4,5}$',
  'a taken handle gets a suffix');
select isnt((select handle from public.profiles where id = :'a3'), 'me',
  'reserved words are never handed out');
select ok((select handle ~ '^[a-z0-9_-]{3,30}$' from public.profiles where id = :'a3'),
  'generated handles pass the format check');

select isnt((select username from public.profiles where id = :'a4'), 'Ana Silva',
  'a taken username no longer fails the signup');
select matches((select username from public.profiles where id = :'a4'), '^Ana Silva-',
  'it gets a suffix instead');

select tests.as_user(:'a1');
select throws_ok($$ select public.make_unique_handle('x') $$, '42501', null,
  'clients cannot call the generator');
reset role;

select * from finish();
rollback;
