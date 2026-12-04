-- Pin and bookmark privacy (risk register rows 7-10, found by the F27 RLS
-- tests). Safe to apply before or after the frontend deploy: the app already
-- filters is_hidden itself and never writes moderation columns or counters.
--
-- 1. Hidden pins: pins_select_auth was USING (true) for signed-in users, so a
--    moderated pin was still returned by the API. Now everyone (signed in or
--    not) reads pins that are not hidden; a hidden pin is readable only by its
--    author and by admins. The admin API uses the service role and is not
--    affected.
-- 2. Signed-out visitors: anon had no SELECT policy on pins, so public profile
--    pages (/u/:handle) showed no pins. They now read visible pins.
-- 3. Comments on a hidden pin follow the pin: readable only where the pin is.
-- 4. Moderation sticks: authors could set is_hidden = false and reset
--    report_count on their own pin. A BEFORE trigger now rejects client
--    changes to is_hidden, the counters, id, created_by and created_at, and
--    resets them on insert. The counter / auto-hide triggers are SECURITY
--    DEFINER (run as postgres) and the admin API uses service_role, so both
--    still work.
-- 5. Bookmarks: any signed-in user could list who bookmarked what. SELECT is
--    now limited to your own bookmarks; pins.bookmark_count still shows totals.

-- 1 + 2: pins SELECT
alter policy pins_select_auth on public.pins rename to pins_select_visible;
alter policy pins_select_visible on public.pins
  to anon, authenticated
  using (not is_hidden);

-- Separate policy so anon never evaluates is_admin() (anon has no EXECUTE).
create policy pins_select_own_or_admin on public.pins
  as permissive for select to authenticated
  using ((created_by = (select auth.uid())) or (select public.is_admin()));

-- 3: comments follow their pin's visibility (the subquery runs under the pins
-- policies above).
alter policy pin_comments_select_all on public.pin_comments
  using (exists (select 1 from public.pins p where p.id = pin_comments.pin_id));

-- 4: moderation columns and counters are server-only
create or replace function public.fn_pins_guard()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.is_hidden := false;
      new.report_count := 0;
      new.bookmark_count := 0;
      new.comment_count := 0;
      new.created_at := now();
    elsif new.id is distinct from old.id
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at
       or new.is_hidden is distinct from old.is_hidden
       or new.report_count is distinct from old.report_count
       or new.bookmark_count is distinct from old.bookmark_count
       or new.comment_count is distinct from old.comment_count then
      raise exception 'id, author, created_at, is_hidden and counters cannot be changed'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$function$;

create trigger trg_pins_guard
  before insert or update on public.pins
  for each row execute function public.fn_pins_guard();

-- 5: bookmarks are private to their owner
alter policy "Authenticated users can view all bookmarks" on public.pin_bookmarks
  rename to pin_bookmarks_select_own;
alter policy pin_bookmarks_select_own on public.pin_bookmarks
  using ((select auth.uid()) = user_id);
