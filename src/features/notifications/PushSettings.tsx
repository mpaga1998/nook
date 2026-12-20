import { useEffect, useState } from 'react';
import { Bell } from '@phosphor-icons/react';
import { toast } from 'sonner';
import {
  currentSubscription,
  DEFAULT_PREFS,
  disablePush,
  enablePush,
  loadPrefs,
  pushSupport,
  savePrefs,
  type PushPrefs,
  type PushSupport,
} from './pushApi';
import { track } from '../../lib/analytics';

const KINDS: ReadonlyArray<{ key: keyof PushPrefs; label: string }> = [
  { key: 'push_like', label: 'Likes on my pins' },
  { key: 'push_bookmark', label: 'Saves of my pins' },
  { key: 'push_comment', label: 'Comments on my pins' },
  { key: 'push_follow', label: 'New followers' },
];

const HINT: Partial<Record<PushSupport, string>> = {
  'needs-install': 'On iPhone and iPad, add nook to your home screen first (Share, then Add to Home Screen), then turn this on from there.',
  unsupported: "This browser can't show push notifications.",
  blocked: 'Notifications are blocked for nook. Allow them in your browser or phone settings, then come back.',
};

/** Batch 11: push on/off for this device and which kinds to get. */
export function PushSettings() {
  const [support] = useState<PushSupport>(() => pushSupport());
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [prefs, setPrefs] = useState<PushPrefs>(DEFAULT_PREFS);

  useEffect(() => {
    if (support !== 'ok') return;
    let cancelled = false;
    void currentSubscription().then((sub) => { if (!cancelled) setEnabled(Boolean(sub)); });
    void loadPrefs().then((p) => { if (!cancelled) setPrefs(p); }).catch(() => { /* defaults */ });
    return () => { cancelled = true; };
  }, [support]);

  // Nothing to offer until push is set up on the server side.
  if (support === 'unconfigured') return null;

  const toggle = async () => {
    setBusy(true);
    try {
      if (enabled) {
        await disablePush();
        setEnabled(false);
        toast.success('Push notifications are off on this device.');
      } else {
        await enablePush();
        setEnabled(true);
        track('push_enabled');
        toast.success('Push notifications are on.');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't change notifications.");
    } finally {
      setBusy(false);
    }
  };

  const setKind = async (key: keyof PushPrefs, value: boolean) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    try {
      await savePrefs(next);
    } catch {
      setPrefs(prefs);
      toast.error("Couldn't save that setting.");
    }
  };

  return (
    <section aria-labelledby="push-heading" className="mb-4 bg-white rounded-2xl border border-black/[0.08] shadow-sm p-4">
      <div className="flex items-start gap-3">
        <Bell size={22} className="text-brand-700 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <h2 id="push-heading" className="m-0 text-sm font-semibold text-ink">Push notifications</h2>
          <p className="m-0 mt-0.5 text-xs text-sand-600 leading-relaxed">
            {support === 'ok'
              ? enabled
                ? 'On for this device.'
                : 'Get a notification on this device when someone likes, saves or comments on your pins, or follows you.'
              : HINT[support]}
          </p>
        </div>
        {support === 'ok' && enabled !== null && (
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Push notifications on this device"
            onClick={() => void toggle()}
            disabled={busy}
            className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border-none cursor-pointer min-h-[32px] disabled:opacity-60 ${
              enabled ? 'bg-brand-700 text-white' : 'bg-sand-100 text-ink'
            }`}
          >
            {busy ? '…' : enabled ? 'On' : 'Turn on'}
          </button>
        )}
      </div>

      {support === 'ok' && enabled && (
        <fieldset className="mt-3 border-none p-0 m-0 grid gap-2">
          <legend className="sr-only">Notify me about</legend>
          {KINDS.map((k) => (
            <label key={k.key} className="flex items-center gap-2 text-sm text-sand-800 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs[k.key]}
                onChange={(e) => void setKind(k.key, e.target.checked)}
                className="w-4 h-4 accent-brand-700"
              />
              {k.label}
            </label>
          ))}
        </fieldset>
      )}
    </section>
  );
}
