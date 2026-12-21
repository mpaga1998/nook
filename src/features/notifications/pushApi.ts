import { supabase, getAuthUser } from '../../lib/supabaseClient';
import { isIosSafari, isStandalone } from '../../lib/installHint';

/**
 * Batch 11: web push on this device, plus the per-type settings.
 * The server side is api/push/send.ts; the service worker side is public/push-sw.js.
 */

export type PushSupport = 'ok' | 'unsupported' | 'needs-install' | 'unconfigured' | 'blocked';

export interface PushPrefs {
  push_like: boolean;
  push_bookmark: boolean;
  push_comment: boolean;
  push_follow: boolean;
}

export const DEFAULT_PREFS: PushPrefs = { push_like: true, push_bookmark: true, push_comment: true, push_follow: true };

const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? '';

/** VAPID keys are URL-safe base64; PushManager wants raw bytes. Exported for tests. */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushSupport(): PushSupport {
  if (typeof window === 'undefined') return 'unsupported';
  if (!VAPID_PUBLIC_KEY) return 'unconfigured';
  // iPhone and iPad only allow push for apps added to the home screen.
  if (isIosSafari(navigator.userAgent, navigator.maxTouchPoints) && !isStandalone()) return 'needs-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return 'ok';
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000));
  return Promise.race([navigator.serviceWorker.ready, timeout]);
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await registration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Ask for permission, subscribe this device and register it. */
export async function enablePush(): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? 'Notifications are blocked for nook. Allow them in your browser settings.'
      : 'Notifications were not allowed.');
  }
  const reg = await registration();
  if (!reg) throw new Error("This browser can't receive push notifications from nook yet. Reload and try again.");
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) }));
  const json = sub.toJSON();
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint,
    p_p256dh: json.keys?.p256dh ?? '',
    p_auth: json.keys?.auth ?? '',
    p_user_agent: navigator.userAgent.slice(0, 300),
  });
  if (error) throw new Error("Couldn't turn on notifications. Try again in a moment.");
}

/** Unsubscribe this device and forget it. */
export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe().catch(() => false);
}

export async function loadPrefs(): Promise<PushPrefs> {
  const { data, error } = await supabase
    .from('notification_settings')
    .select('push_like, push_bookmark, push_comment, push_follow')
    .maybeSingle();
  if (error) throw error;
  return data ?? DEFAULT_PREFS;
}

export async function savePrefs(prefs: PushPrefs): Promise<void> {
  const { data: auth } = await getAuthUser();
  if (!auth.user) throw new Error('Not signed in');
  const { error } = await supabase
    .from('notification_settings')
    .upsert({ user_id: auth.user.id, ...prefs, updated_at: new Date().toISOString() });
  if (error) throw error;
}
