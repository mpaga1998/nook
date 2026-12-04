-- F27: helpers for the RLS tests in this folder (run with `npx supabase test db`
-- against the LOCAL stack only). This file commits a `tests` schema into the
-- local database; the other files each run in a transaction and roll back.
-- Never run these against the hosted project.
begin;
create extension if not exists pgtap with schema extensions;
select plan(1);

create schema if not exists tests;
grant usage on schema tests to anon, authenticated;

-- A user in auth.users; handle_new_user() creates the profile row.
create or replace function tests.create_user(username text)
returns uuid language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          username || '@rls.test', jsonb_build_object('username', username), now(), now());
  return uid;
end $$;

-- Act as a signed-in user for the rest of the transaction (until reset role).
create or replace function tests.as_user(uid uuid)
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  select set_config('role', 'authenticated', true);
$$;

-- Act as a signed-out visitor.
create or replace function tests.as_anon()
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select set_config('role', 'anon', true);
$$;

grant execute on all functions in schema tests to anon, authenticated;

select has_function('tests', 'as_user', array['uuid'], 'test helpers installed');
select * from finish();
commit;
