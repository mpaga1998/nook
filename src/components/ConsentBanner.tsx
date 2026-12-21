import { useEffect, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { getConsent, onConsentChange, setConsent, type ConsentChoice } from '../lib/consent';

/**
 * Batch 12: asks once whether nook may measure usage (Vercel Web Analytics)
 * and send error reports (Sentry). Renders <Analytics /> only after "Allow".
 * The choice can be changed later from the Privacy page.
 */
export function ConsentBanner({ onAllow }: { onAllow: () => void }) {
  const [choice, setChoice] = useState<ConsentChoice | null>(() => getConsent());

  useEffect(() => onConsentChange(setChoice), []);
  useEffect(() => {
    if (choice === 'all') onAllow();
  }, [choice, onAllow]);

  // Speed E: Speed Insights reports real load and interaction times from
  // visitors' devices. It's measurement too, so it waits for the same "Allow".
  if (choice === 'all') return <><Analytics /><SpeedInsights /></>;
  if (choice === 'essential') return null;

  return (
    <div
      role="region"
      aria-label="Privacy choice"
      className="fixed inset-x-3 bottom-3 z-[10000] sm:left-auto sm:right-4 sm:bottom-4 sm:max-w-sm bg-white text-ink rounded-2xl border border-black/[0.08] shadow-[0_18px_48px_rgba(0,0,0,0.18)] p-4"
    >
      <p className="text-sm m-0">
        Can nook count page visits and send crash reports? It helps us fix bugs. No ads, nothing
        sold, and the app works the same either way.{' '}
        <a href="/privacy" className="underline">Privacy</a>
      </p>
      <div className="flex gap-2 justify-end mt-3">
        <button
          type="button"
          onClick={() => setConsent('essential')}
          className="px-3 py-2 rounded-lg border border-black/[0.18] bg-white text-sm font-semibold min-h-[40px] cursor-pointer"
        >
          No thanks
        </button>
        <button
          type="button"
          onClick={() => setConsent('all')}
          className="px-3 py-2 rounded-lg bg-brand-700 text-white text-sm font-semibold min-h-[40px] cursor-pointer border-none"
        >
          Allow
        </button>
      </div>
    </div>
  );
}
