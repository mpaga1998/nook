-- Batch 13: hostel accounts. A traveler account applies to become a hostel;
-- an admin checks it by hand on /admin and approves or rejects it. Only an
-- approval (service role) can make an account a hostel.

-- ── Profiles ────────────────────────────────────────────────────────────────
alter table public.profiles add column if not exists hostel_verified_at timestamptz;
grant select (hostel_verified_at) on public.profiles to anon, authenticated;

-- Clients can no longer change role or hostel_verified_at, and only hostel
-- accounts can change hostel_name. Same function as 20261205090000 plus the
-- hostel rules.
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
      new.role := 'traveler';
      new.hostel_name := null;
      new.hostel_verified_at := null;
      new.adult_confirmed_at := case when new.adult_confirmed_at is not null then now() end;
      new.terms_accepted_at := case when new.terms_accepted_at is not null then now() end;
    else
      if new.id is distinct from old.id
         or new.created_at is distinct from old.created_at
         or new.is_admin is distinct from old.is_admin
         or new.followers_count is distinct from old.followers_count
         or new.following_count is distinct from old.following_count
         or new.role is distinct from old.role
         or new.hostel_verified_at is distinct from old.hostel_verified_at then
        raise exception 'id, created_at, is_admin, role, hostel verification and follower counts cannot be changed'
          using errcode = '42501';
      end if;
      if old.role <> 'hostel' and new.hostel_name is distinct from old.hostel_name then
        raise exception 'only hostel accounts have a hostel name' using errcode = '42501';
      end if;
      if old.role = 'hostel' and new.hostel_name is distinct from old.hostel_name
         and coalesce(char_length(btrim(new.hostel_name)), 0) not between 2 and 80 then
        raise exception 'hostel name must be 2 to 80 characters' using errcode = '23514';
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

-- ── Applications ────────────────────────────────────────────────────────────
create table public.hostel_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  hostel_name text not null,
  city text not null,
  website_url text not null,
  booking_url text,
  message text,
  status text not null default 'pending',
  review_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint hostel_applications_status check (status in ('pending', 'approved', 'rejected')),
  constraint hostel_applications_name_len check (char_length(btrim(hostel_name)) between 2 and 80),
  constraint hostel_applications_city_len check (char_length(btrim(city)) between 1 and 80),
  constraint hostel_applications_website check (website_url ~* '^https?://[^\s/]+\.[^\s]+$' and char_length(website_url) <= 300),
  constraint hostel_applications_booking check (booking_url is null or (booking_url ~* '^https?://[^\s/]+\.[^\s]+$' and char_length(booking_url) <= 300)),
  constraint hostel_applications_message_len check (message is null or char_length(message) <= 1000),
  constraint hostel_applications_note_len check (review_note is null or char_length(review_note) <= 500)
);
-- One open application per account.
create unique index hostel_applications_one_pending on public.hostel_applications (user_id) where status = 'pending';
create index hostel_applications_pending_idx on public.hostel_applications (created_at) where status = 'pending';

alter table public.hostel_applications enable row level security;
create policy hostel_applications_insert_own on public.hostel_applications
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending' and review_note is null and reviewed_at is null
    and not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'hostel')
  );
create policy hostel_applications_select_own on public.hostel_applications
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.hostel_applications from anon;
grant select, insert on public.hostel_applications to authenticated;
