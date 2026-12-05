import type { VercelRequest, VercelResponse } from '@vercel/node';
import { timingSafeEqual } from 'node:crypto';
import webpush from 'web-push';
import { initSupabase } from '../lib/supabaseServer.js';
import { captureApiError } from '../lib/sentryServer.js';
import { createLogger } from '../lib/log.js';
import { pushMessage, wantsPush } from '../lib/pushMessage.js';

/**
 * Batch 11: POST /api/push/send { notification_id }
 *
 * Called by the database (trigger trg_notifications_push via pg_net) after a
 * notification is inserted, with the shared secret in x-push-secret. Looks up
 * the recipient's devices and settings and sends one web push to each device.
 * Devices the push service reports gone (404/410) are deleted.
 *
 * Env: VAPID_PUBLIC_KEY (same value as VITE_VAPID_PUBLIC_KEY), VAPID_PRIVATE_KEY,
 * VAPID_SUBJECT (mailto: or https: contact), PUSH_WEBHOOK_SECRET.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function secretMatches(given: unknown, expected: string): boolean {
  if (typeof given !== 'string' || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const log = createLogger(req);
  if (req.method !== 'POST') {
    res.status(405).end();
    return;
  }
  if (!secretMatches(req.headers['x-push-secret'], process.env.PUSH_WEBHOOK_SECRET ?? '')) {
    res.status(401).json({ success: false });
    return;
  }
  const publicKey = process.env.VAPID_PUBLIC_KEY ?? process.env.VITE_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) {
    log.warn('PUSH: VAPID keys not configured; skipping');
    res.status(200).json({ success: true, sent: 0, skipped: 'not configured' });
    return;
  }

  const id = (req.body as { notification_id?: unknown } | undefined)?.notification_id;
  if (typeof id !== 'string' || !UUID_RE.test(id)) {
    res.status(400).json({ success: false, error: 'notification_id required' });
    return;
  }

  try {
    const supabase = initSupabase();
    const { data: n, error } = await supabase
      .from('notifications')
      .select('id, kind, recipient_id, pin_id, actor:profiles!notifications_actor_id_fkey(username, handle), pin:pins(title)')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    if (!n) {
      res.status(200).json({ success: true, sent: 0 });
      return;
    }

    const [{ data: settings }, { data: devices, error: devErr }] = await Promise.all([
      supabase.from('notification_settings').select('push_like, push_bookmark, push_comment, push_follow').eq('user_id', n.recipient_id).maybeSingle(),
      supabase.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', n.recipient_id),
    ]);
    if (devErr) throw devErr;
    if (!devices?.length || !wantsPush(n.kind, settings)) {
      res.status(200).json({ success: true, sent: 0 });
      return;
    }

    const payload = JSON.stringify(
      pushMessage({
        kind: n.kind,
        actorName: n.actor?.handle ? `@${n.actor.handle}` : n.actor?.username ?? 'Someone',
        actorHandle: n.actor?.handle,
        pinId: n.pin_id,
        pinTitle: n.pin?.title,
      })
    );
    webpush.setVapidDetails(subject, publicKey, privateKey);

    const gone: string[] = [];
    const results = await Promise.allSettled(
      devices.map((d) =>
        webpush
          .sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { TTL: 60 * 60 * 24, urgency: 'normal' })
          .catch((err: { statusCode?: number }) => {
            if (err.statusCode === 404 || err.statusCode === 410) gone.push(d.id);
            throw err;
          })
      )
    );
    if (gone.length) await supabase.from('push_subscriptions').delete().in('id', gone);
    const sent = results.filter((r) => r.status === 'fulfilled').length;
    log.info({ sent, failed: results.length - sent, removed: gone.length }, 'PUSH: sent');
    res.status(200).json({ success: true, sent });
  } catch (err) {
    captureApiError(err);
    log.error({ err: err instanceof Error ? err.message : err }, 'PUSH: failed');
    res.status(500).json({ success: false });
  }
}
