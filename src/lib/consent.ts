/**
 * Batch 12: the visitor's choice about optional measurement.
 *
 * 'all'       → Vercel Web Analytics (page views + the events in analytics.ts)
 *               and Sentry error reports are on.
 * 'essential' → neither loads. The app works the same.
 * null        → not chosen yet: nothing optional loads and the banner shows.
 *
 * Stored in localStorage only (no cookie, nothing sent to our servers).
 */
export type ConsentChoice = 'all' | 'essential';

export const CONSENT_KEY = 'nook_consent_v1';
const EVENT = 'nook:consent';

export function getConsent(): ConsentChoice | null {
  try {
    const v = localStorage.getItem(CONSENT_KEY);
    return v === 'all' || v === 'essential' ? v : null;
  } catch {
    return null;
  }
}

export function hasMeasurementConsent(): boolean {
  return getConsent() === 'all';
}

/** Save a choice (null clears it, which shows the banner again). */
export function setConsent(choice: ConsentChoice | null): void {
  try {
    if (choice) localStorage.setItem(CONSENT_KEY, choice);
    else localStorage.removeItem(CONSENT_KEY);
  } catch {
    // Private mode without storage: the choice lasts for this page only.
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: choice }));
}

export function onConsentChange(cb: (choice: ConsentChoice | null) => void): () => void {
  const handler = (e: Event) => cb((e as CustomEvent<ConsentChoice | null>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
