-- Batch 11: web push for likes, saves, comments and follows.
--
-- Flow: a notifications row is inserted (existing triggers) → the trigger
-- below POSTs its id to /api/push/send with pg_net → the API looks up the
-- recipient's devices and settings and sends the push. The URL and shared
-- secret live in Supabase Vault (push_webhook_url, push_webhook_secret); until
-- both exist the trigger does nothing, so this migration is safe to run first.

create extension if not exists pg_net with schema extensions;

-- ── Devices ──────────────────────────────────────────────────────────────────
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  constraint push_subscriptions_endpoint_https check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  constraint push_subscriptions_key_len check (char_length(p256dh) <= 200 and char_length(auth) <= 100)
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
-- Read and delete your own devices. Writes go through save_push_subscription,
-- which can move a browser's endpoint from a previous account to this one.
create policy push_subscriptions_select_own on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy push_subscriptions_delete_own on public.push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.push_subscriptions from anon;
grant select, delete on public.push_subscriptions to authenticated;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if (select count(*) from public.push_subscriptions where user_id = auth.uid() and endpoint <> p_endpoint) >= 10 then
    -- Keep the 9 newest devices.
    delete from public.push_subscriptions where id in (
      select id from public.push_subscriptions where user_id = auth.uid() and endpoint <> p_endpoint
      order by created_at desc offset 9
    );
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now();
end;
$$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- ── Per-type settings ────────────────────────────────────────────────────────
create table public.notification_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  push_like boolean not null default true,
  push_bookmark boolean not null default true,
  push_comment boolean not null default true,
  push_follow boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.notification_settings enable row level security;
create policy notification_settings_own on public.notification_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
revoke all on public.notification_settings from anon;
grant select, insert, update on public.notification_settings to authenticated;

-- ── Hand-off to the push sender ─────────────────────────────────────────────
create or replace function public.notify_push_webhook()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  -- Nobody to push to: skip the HTTP call.
  if not exists (select 1 from public.push_subscriptions where user_id = new.recipient_id) then
    return new;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_webhook_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_webhook_secret';
  if v_url is null or v_secret is null then
    return new;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('notification_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  -- A push problem must never block the like/comment/follow itself.
  raise warning 'push webhook skipped: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.notify_push_webhook() from public, anon, authenticated;

create trigger trg_notifications_push
  after insert on public.notifications
  for each row execute function public.notify_push_webhook();
