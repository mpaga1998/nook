-- update_pin_bookmark_count() was the only public function without a fixed
-- search_path. When Supabase Auth deletes a user, the pin_bookmarks cascade
-- fires this trigger as supabase_auth_admin, whose search_path doesn't include
-- public, so `UPDATE pins` failed with "relation pins does not exist" and the
-- whole user deletion rolled back (F11).
--
-- Same body, schema-qualified, with search_path pinned like the other
-- trigger functions. Also clamps the count at 0 on delete.

create or replace function public.update_pin_bookmark_count()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if tg_op = 'INSERT' then
    update public.pins set bookmark_count = coalesce(bookmark_count, 0) + 1 where id = new.pin_id;
  elsif tg_op = 'DELETE' then
    update public.pins set bookmark_count = greatest(coalesce(bookmark_count, 0) - 1, 0) where id = old.pin_id;
  end if;
  return null;
end;
$function$;
