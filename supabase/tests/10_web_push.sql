-- Batch 11: push devices and settings are private; the push trigger never blocks.
begin;
select plan(8);

select tests.create_user('cara') as cara \gset
select tests.create_user('dev') as dev \gset

select tests.as_user(:'cara');
select lives_ok(
  $$ select public.save_push_subscription('https://push.example.com/abc', 'p256', 'authkey', 'Android Chrome') $$,
  'a signed-in person can register a device');
select is((select count(*)::int from public.push_subscriptions), 1, 'and sees it');
insert into public.notification_settings (push_like) values (false);
select is((select push_like from public.notification_settings), false, 'and can turn off like pushes');
reset role;

select tests.as_user(:'dev');
select is((select count(*)::int from public.push_subscriptions), 0, 'someone else cannot see the device');
select is((select count(*)::int from public.notification_settings), 0, 'or the settings');
select public.save_push_subscription('https://push.example.com/abc', 'p256', 'authkey');
reset role;
select is((select user_id from public.push_subscriptions where endpoint = 'https://push.example.com/abc'), :'dev'::uuid,
  'a browser that signs in to another account moves its device to that account');

set local role anon;
select throws_ok($$ select public.save_push_subscription('https://x.example.com/1', 'a', 'b') $$,
  '42501', null, 'guests cannot register devices');
reset role;

-- No Vault secrets here: the trigger must skip quietly.
select lives_ok(
  format($$ insert into public.notifications (recipient_id, actor_id, kind) values (%L, %L, 'follow') $$, :'dev', :'cara'),
  'a notification still saves when push is not configured');

select * from finish();
rollback;
