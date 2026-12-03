-- F7 (part 1 of the profile hardening). Safe to apply before or after the
-- matching frontend deploy.
--
-- 1. Signed-in users could update any column of their own profile, including
--    is_admin and the follower counters. A BEFORE trigger now rejects changes
--    to those columns from client roles (anon, authenticated). The counter
--    triggers and handle_new_user run as the table owner, so they are not
--    affected.
-- 2. `age` is now derived from `dob` on every write, so the public age shown
--    on profiles and used by the pin age filter can't be set by hand. It is
--    accurate as of the last profile save.
-- 3. get_my_profile() and is_admin() give the client its own private fields
--    once those columns stop being readable directly (next migration).
-- 4. The admin branch of the pin_reports SELECT policy uses is_admin()
--    instead of reading profiles.is_admin as the caller.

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
    elsif new.id is distinct from old.id
       or new.created_at is distinct from old.created_at
       or new.is_admin is distinct from old.is_admin
       or new.followers_count is distinct from old.followers_count
       or new.following_count is distinct from old.following_count then
      raise exception 'id, created_at, is_admin and follower counts cannot be changed'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$function$;

create trigger trg_profiles_guard
  before insert or update on public.profiles
  for each row execute function public.fn_profiles_guard();

-- Backfill age for existing rows (runs as owner, so the guard allows it).
update public.profiles set dob = dob;

create or replace function public.get_my_profile()
 returns setof public.profiles
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select * from public.profiles where id = auth.uid();
$function$;

create or replace function public.is_admin()
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$function$;

revoke execute on function public.get_my_profile() from public, anon;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.get_my_profile() to authenticated;
grant execute on function public.is_admin() to authenticated;

drop policy pin_reports_select_own_or_admin on public.pin_reports;
create policy pin_reports_select_own_or_admin on public.pin_reports as permissive for select to authenticated
  using (((reporter_id = auth.uid()) OR public.is_admin()));
