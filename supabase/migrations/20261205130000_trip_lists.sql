-- Batch 10: trip lists in My Map ("Lisbon, March").
-- A saved place belongs to at most one list. Deleting a list keeps its places
-- on My Map (list_id goes back to null).

create table public.trip_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint trip_lists_name_len check (char_length(btrim(name)) between 1 and 60)
);

create unique index trip_lists_user_name_idx on public.trip_lists (user_id, lower(btrim(name)));

alter table public.trip_lists enable row level security;

create policy trip_lists_own on public.trip_lists
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.trip_lists from anon;
grant select, insert, update, delete on public.trip_lists to authenticated;

alter table public.saved_places
  add column list_id uuid references public.trip_lists(id) on delete set null;

create index saved_places_list_idx on public.saved_places (list_id) where list_id is not null;

-- A place can only go into one of its owner's own lists. Runs as the caller,
-- so RLS on trip_lists already hides everyone else's lists.
create or replace function public.saved_places_list_owner_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.list_id is not null and not exists (
    select 1 from public.trip_lists l where l.id = new.list_id and l.user_id = new.user_id
  ) then
    raise exception 'trip list not found' using errcode = '23503';
  end if;
  return new;
end;
$$;

create trigger trg_saved_places_list_owner
  before insert or update of list_id, user_id on public.saved_places
  for each row execute function public.saved_places_list_owner_check();

-- At most 50 lists per person keeps the My Map list bar usable.
create or replace function public.trip_lists_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.trip_lists where user_id = new.user_id) >= 50 then
    raise exception 'You can have up to 50 trip lists.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger trg_trip_lists_limit
  before insert on public.trip_lists
  for each row execute function public.trip_lists_limit();
