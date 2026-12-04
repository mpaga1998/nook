-- Second half of the F11 deletion fix. With search_path pinned (previous
-- migration), deleting a user got one step further and then failed with
-- "permission denied for table pins": the pin_bookmarks cascade runs this
-- trigger as supabase_auth_admin, which has no rights on public.pins.
-- Every other counter trigger is SECURITY DEFINER (owned by postgres); this
-- one now matches. It only ever updates bookmark_count on the bookmarked pin.

alter function public.update_pin_bookmark_count() security definer;
