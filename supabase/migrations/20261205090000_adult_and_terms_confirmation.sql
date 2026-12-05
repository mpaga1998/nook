-- Batch 2 of the road-to-5/5 plan: lighter signup.
--
-- Signup no longer asks for first name, last name and date of birth. Instead
-- every account confirms once that the person is 18 or older and accepts the
-- Terms. Email signups confirm on the form (passed as user metadata);
-- Google sign-ins confirm on a one-time screen after the first sign-in.
--
-- 1. Two private timestamps on profiles. They are NOT added to the public
--    column SELECT grant, so only the owner reads them (get_my_profile()).
-- 2. Existing accounts passed the old date-of-birth gate, so they are
--    backfilled with their created_at.
-- 3. handle_new_user() fills them from signup metadata, and takes the first
--    name from a Google profile's full_name when there is no first_name.
-- 4. The profiles guard makes the timestamps tamper-proof for client roles:
--    setting one records now(), and once set it can't be cleared or moved.

alter table public.profiles
  add column if not exists adult_confirmed_at timestamptz,
  add column if not exists terms_accepted_at timestamptz;

update public.profiles
   set adult_confirmed_at = coalesce(adult_confirmed_at, created_at),
       terms_accepted_at = coalesce(terms_accepted_at, created_at)
 where adult_confirmed_at is null or terms_accepted_at is null;

create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (
    id, first_name, last_name, username, role, adult_confirmed_at, terms_accepted_at
  )
  values (
    new.id,
    coalesce(meta->>'first_name', split_part(coalesce(meta->>'full_name', meta->>'name', ''), ' ', 1), ''),
    coalesce(meta->>'last_name', ''),
    coalesce(nullif(meta->>'username', ''), split_part(new.email, '@', 1)),
    'traveler',
    case when meta->>'adult_confirmed' = 'true' then now() end,
    case when meta->>'terms_accepted' = 'true' then now() end
  )
  on conflict (id) do nothing;

  return new;
end;
$function$;

create or replace function public.fn_profiles_guard()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  new.age := case
    when new.dob is null then null
    else extract(year from pg_catalog.age(current_date, new.dob))::int
  end;

  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.is_admin := false;
      new.followers_count := 0;
      new.following_count := 0;
      new.adult_confirmed_at := case when new.adult_confirmed_at is not null then now() end;
      new.terms_accepted_at := case when new.terms_accepted_at is not null then now() end;
    else
      if new.id is distinct from old.id
         or new.created_at is distinct from old.created_at
         or new.is_admin is distinct from old.is_admin
         or new.followers_count is distinct from old.followers_count
         or new.following_count is distinct from old.following_count then
        raise exception 'id, created_at, is_admin and follower counts cannot be changed'
          using errcode = '42501';
      end if;
      -- Confirmations: set once (stamped with now()), never cleared or moved.
      if old.adult_confirmed_at is not null then
        new.adult_confirmed_at := old.adult_confirmed_at;
      elsif new.adult_confirmed_at is not null then
        new.adult_confirmed_at := now();
      end if;
      if old.terms_accepted_at is not null then
        new.terms_accepted_at := old.terms_accepted_at;
      elsif new.terms_accepted_at is not null then
        new.terms_accepted_at := now();
      end if;
    end if;
  end if;

  return new;
end;
$function$;
