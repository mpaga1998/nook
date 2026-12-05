-- Batch 12: block a user, report comments and profiles.

-- ── Blocks ───────────────────────────────────────────────────────────────────
create table public.user_blocks (
  blocker_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_id);

alter table public.user_blocks enable row level security;
-- Only the person who blocked sees the block; the blocked person is not told.
create policy user_blocks_select_own on public.user_blocks
  for select to authenticated using (blocker_id = (select auth.uid()));
create policy user_blocks_insert_own on public.user_blocks
  for insert to authenticated with check (blocker_id = (select auth.uid()));
create policy user_blocks_delete_own on public.user_blocks
  for delete to authenticated using (blocker_id = (select auth.uid()));
revoke all on public.user_blocks from anon;
grant select, insert, delete on public.user_blocks to authenticated;

-- Hide a blocked person's pins and comments from the one who blocked them.
-- Restrictive: combined with AND on top of the existing read policies.
-- Only for signed-in readers: guests have no blocks (and no access to user_blocks).
create policy pins_hide_blocked on public.pins as restrictive
  for select to authenticated
  using (not exists (
    select 1 from public.user_blocks b
    where b.blocker_id = (select auth.uid()) and b.blocked_id = pins.created_by
  ));
create policy pin_comments_hide_blocked on public.pin_comments as restrictive
  for select to authenticated
  using (not exists (
    select 1 from public.user_blocks b
    where b.blocker_id = (select auth.uid()) and b.blocked_id = pin_comments.user_id
  ));

-- A block ends any follow between the two people.
create or replace function public.user_blocks_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and followee_id = new.blocked_id)
     or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  return new;
end;
$$;
revoke all on function public.user_blocks_after_insert() from public, anon, authenticated;
create trigger trg_user_blocks_after_insert
  after insert on public.user_blocks
  for each row execute function public.user_blocks_after_insert();

-- Someone you blocked can't follow you or comment on your pins.
create or replace function public.reject_if_blocked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_actor uuid;
begin
  if tg_table_name = 'follows' then
    v_owner := new.followee_id;
    v_actor := new.follower_id;
  else
    select created_by into v_owner from public.pins where id = new.pin_id;
    v_actor := new.user_id;
  end if;
  if exists (select 1 from public.user_blocks where blocker_id = v_owner and blocked_id = v_actor) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.reject_if_blocked() from public, anon, authenticated;
create trigger trg_follows_reject_blocked
  before insert on public.follows
  for each row execute function public.reject_if_blocked();
create trigger trg_pin_comments_reject_blocked
  before insert on public.pin_comments
  for each row execute function public.reject_if_blocked();

-- No notifications from people you blocked (likes and saves still count).
create or replace function public.skip_blocked_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.user_blocks where blocker_id = new.recipient_id and blocked_id = new.actor_id) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function public.skip_blocked_notification() from public, anon, authenticated;
create trigger trg_notifications_skip_blocked
  before insert on public.notifications
  for each row execute function public.skip_blocked_notification();

-- ── Reports on comments and profiles ────────────────────────────────────────
-- Pins keep their own pin_reports table (auto-hide after 3 reports).
create table public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  target_type text not null,
  comment_id uuid references public.pin_comments(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  constraint content_reports_target check (
    (target_type = 'comment' and comment_id is not null and profile_id is null)
    or (target_type = 'profile' and profile_id is not null and comment_id is null)
  ),
  constraint content_reports_reason_len check (char_length(btrim(reason)) between 1 and 500),
  constraint content_reports_not_self check (profile_id is distinct from reporter_id)
);
create unique index content_reports_one_comment on public.content_reports (reporter_id, comment_id) where comment_id is not null;
create unique index content_reports_one_profile on public.content_reports (reporter_id, profile_id) where profile_id is not null;
create index content_reports_open_idx on public.content_reports (created_at desc) where resolved_at is null;

alter table public.content_reports enable row level security;
create policy content_reports_insert_own on public.content_reports
  for insert to authenticated with check (reporter_id = (select auth.uid()) and resolved_at is null);
create policy content_reports_select_own on public.content_reports
  for select to authenticated using (reporter_id = (select auth.uid()));
revoke all on public.content_reports from anon;
grant select, insert on public.content_reports to authenticated;
