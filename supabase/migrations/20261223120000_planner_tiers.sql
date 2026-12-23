-- Two planners: the Premium Planner and the standard one. Which one a trip
-- gets, and how many trips are left, is counted here and only by the server.

-- Who has the Premium Planner. For now rows are added by hand.
create table public.planner_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- Null: no end date.
  until timestamptz,
  created_at timestamptz not null default now()
);

-- One row per planned trip. Rewriting a day is not a new trip.
create table public.planner_trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  planner text not null check (planner in ('premium', 'standard')),
  -- Planned as a Premium member, so not one of the free first trips.
  member boolean not null,
  created_at timestamptz not null default now()
);
create index planner_trips_user_idx on public.planner_trips (user_id, created_at);

alter table public.planner_members enable row level security;
alter table public.planner_trips enable row level security;
revoke all on public.planner_members, public.planner_trips from anon, authenticated;
grant select, insert, update, delete on public.planner_members, public.planner_trips to service_role;

-- What someone can still plan. Months are calendar months in UTC. The limits
-- come from the caller (api/lib/plannerAllowance.ts).
create function public.planner_allowance(p_user uuid, p_first int, p_month int, p_member_month int)
returns table (member boolean, premium_left int, standard_left int)
language sql stable security invoker set search_path = '' as $$
  with me as (
    select exists (
      select 1 from public.planner_members m
      where m.user_id = p_user and (m.until is null or m.until > now())
    ) as member
  ), used as (
    select
      count(*) filter (where t.planner = 'premium' and not t.member) as first_trips,
      count(*) filter (where t.planner = 'standard' and t.created_at >= s.month) as standard_trips,
      count(*) filter (where t.member and t.created_at >= s.month) as member_trips
    from (select date_trunc('month', now() at time zone 'utc') at time zone 'utc' as month) s
    left join public.planner_trips t on t.user_id = p_user
  )
  select me.member,
    greatest(0, case when me.member then p_member_month - used.member_trips else p_first - used.first_trips end)::int,
    case when me.member then 0 else greatest(0, p_month - used.standard_trips)::int end
  from me, used;
$$;

-- Take one trip: premium while there are any, then standard. `trip` and
-- `planner` are null when there are none left. The lock stops two requests at
-- once from both taking the last one.
create function public.claim_planner_trip(p_user uuid, p_first int, p_month int, p_member_month int)
returns table (trip uuid, planner text)
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare
  a record;
begin
  perform pg_advisory_xact_lock(hashtextextended('planner_trip:' || p_user::text, 0));
  select * into a from public.planner_allowance(p_user, p_first, p_month, p_member_month);
  if a.premium_left > 0 or a.standard_left > 0 then
    return query
      insert into public.planner_trips as t (user_id, planner, member)
      values (p_user, case when a.premium_left > 0 then 'premium' else 'standard' end, a.member)
      returning t.id, t.planner;
  else
    return query select null::uuid, null::text;
  end if;
end;
$$;

revoke all on function public.planner_allowance(uuid, int, int, int), public.claim_planner_trip(uuid, int, int, int) from public, anon, authenticated;
grant execute on function public.planner_allowance(uuid, int, int, int), public.claim_planner_trip(uuid, int, int, int) to service_role;
