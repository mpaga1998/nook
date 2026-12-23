-- Planner tiers: first trips on the Premium Planner, then a monthly limit.
begin;
select plan(14);

select tests.create_user('ana') as ana \gset
select tests.create_user('ben') as ben \gset

set local role service_role;
select is((public.claim_planner_trip(:'ana', 2, 3, 4)).planner, 'premium', 'the first trip is on the Premium Planner');
select is((public.claim_planner_trip(:'ana', 2, 3, 4)).planner, 'premium', 'and the second');
select results_eq(format($$ select * from public.planner_allowance(%L, 2, 3, 4) $$, :'ana'),
  $$ values (false, 0, 3) $$, 'then the monthly ones are left');
select is((public.claim_planner_trip(:'ana', 2, 3, 4)).planner, 'standard', 'which are on the standard planner');
select public.claim_planner_trip(:'ana', 2, 3, 4), public.claim_planner_trip(:'ana', 2, 3, 4);
select is((public.claim_planner_trip(:'ana', 2, 3, 4)).trip, null, 'and end at the limit');
select is((select count(*)::int from public.planner_trips where user_id = :'ana'), 5, 'a refused trip is not counted');

update public.planner_trips set created_at = now() - interval '40 days' where user_id = :'ana';
select results_eq(format($$ select * from public.planner_allowance(%L, 2, 3, 4) $$, :'ana'),
  $$ values (false, 0, 3) $$, 'a new month brings new standard trips, and no new first trips');

insert into public.planner_members (user_id, until) values (:'ana', now() + interval '1 day');
select is((public.claim_planner_trip(:'ana', 2, 3, 4)).planner, 'premium', 'a member gets the Premium Planner');
select results_eq(format($$ select * from public.planner_allowance(%L, 2, 3, 4) $$, :'ana'),
  $$ values (true, 3, 0) $$, 'with their own monthly limit');
update public.planner_members set until = now() - interval '1 day' where user_id = :'ana';
select results_eq(format($$ select * from public.planner_allowance(%L, 2, 3, 4) $$, :'ana'),
  $$ values (false, 0, 3) $$, 'until it ends');
select results_eq(format($$ select * from public.planner_allowance(%L, 2, 3, 4) $$, :'ben'),
  $$ values (false, 2, 3) $$, 'nobody else''s trips count');
reset role;

select tests.as_user(:'ana');
select throws_ok(format($$ insert into public.planner_members (user_id) values (%L) $$, :'ana'), '42501', null, 'you cannot make yourself a member');
select throws_ok($$ delete from public.planner_trips $$, '42501', null, 'or clear your count');
select throws_ok(format($$ select public.claim_planner_trip(%L, 99, 99, 99) $$, :'ana'), '42501', null, 'or set your own limits');
reset role;

select * from finish();
rollback;
