-- Batch 6 of the road-to-5/5 plan: every account gets a handle, so every
-- author has a public page (/u/:handle) and shows up in follow suggestions.
--
-- 1. public.make_unique_handle(base): a valid, unused handle derived from a
--    username or email prefix ("Ana Silva" → "anasilva", then "anasilva-4821"
--    if taken). Reserved words (app routes) get a suffix too.
-- 2. handle_new_user() now sets it on signup (it keeps the batch 2 changes).
--    It also makes the username unique: a Google sign-in whose email prefix
--    is already someone's username used to fail the whole signup with
--    "Database error saving new user"; now it gets a numeric suffix.
-- 3. Existing accounts without a handle get one. People can still change it
--    in their profile.

create or replace function public.make_unique_handle(base text)
 returns text
 language plpgsql
 volatile
 set search_path to 'public'
as $function$
declare
  reserved text[] := array[
    'admin','api','app','auth','login','signup','signin','logout','settings','profile','profiles',
    'me','user','users','u','home','help','support','about','terms','guidelines','privacy','legal',
    'static','public','assets','images','img','css','js','feed','notifications','follow','followers',
    'following','search','explore','map','maps','pin','pins','itinerary','itineraries','backpack',
    'nook','backpackmap','official','staff','moderator','mod','system','null','undefined','true',
    'false','trip','p','dev'
  ];
  stem text;
  candidate text;
  tries int := 0;
begin
  stem := left(regexp_replace(lower(coalesce(base, '')), '[^a-z0-9_-]', '', 'g'), 24);
  if char_length(stem) < 3 then
    stem := 'traveler';
  end if;
  candidate := stem;
  while candidate = any (reserved)
     or exists (select 1 from public.profiles where handle = candidate) loop
    tries := tries + 1;
    if tries > 20 then
      candidate := stem || '-' || substr(md5(random()::text), 1, 5);
    else
      candidate := stem || '-' || (1000 + floor(random() * 9000))::int;
    end if;
  end loop;
  return candidate;
end;
$function$;

revoke all on function public.make_unique_handle(text) from public, anon, authenticated;

create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  uname text := coalesce(nullif(trim(meta->>'username'), ''), split_part(new.email, '@', 1), 'traveler');
  base_name text;
  tries int := 0;
begin
  base_name := left(uname, 40);
  while exists (select 1 from public.profiles where username = uname) loop
    tries := tries + 1;
    uname := base_name || '-' || (1000 + floor(random() * 9000))::int;
    if tries > 20 then
      uname := base_name || '-' || substr(md5(random()::text), 1, 6);
    end if;
  end loop;

  insert into public.profiles (
    id, first_name, last_name, username, role, handle, adult_confirmed_at, terms_accepted_at
  )
  values (
    new.id,
    coalesce(meta->>'first_name', split_part(coalesce(meta->>'full_name', meta->>'name', ''), ' ', 1), ''),
    coalesce(meta->>'last_name', ''),
    uname,
    'traveler',
    public.make_unique_handle(uname),
    case when meta->>'adult_confirmed' = 'true' then now() end,
    case when meta->>'terms_accepted' = 'true' then now() end
  )
  on conflict (id) do nothing;

  return new;
end;
$function$;

-- Backfill one row at a time so each new handle is visible to the next check.
do $$
declare
  r record;
begin
  for r in select id, username from public.profiles where handle is null order by created_at loop
    update public.profiles set handle = public.make_unique_handle(r.username) where id = r.id;
  end loop;
end;
$$;
