-- F6. Profiles stay publicly readable row by row (pins, feed, comments and
-- public profile pages embed them), but only these columns can be read by
-- client roles. dob, first_name, last_name and is_admin are no longer
-- readable through the API; a user reads their own via get_my_profile().
--
-- Apply only after the frontend that uses get_my_profile()/is_admin() and
-- profiles.age (instead of profiles.dob) is live.

revoke select on public.profiles from anon, authenticated;

grant select (
  id, created_at, username, role, hostel_name, country_code, avatar_url,
  age, handle, bio, followers_count, following_count
) on public.profiles to anon, authenticated;
