/**
 * Thin wrapper around Vercel Web Analytics.
 *
 * Safe to call unconditionally — it no-ops when:
 *   - Running locally outside a Vercel deployment.
 *   - The @vercel/analytics SDK hasn't activated yet.
 *   - The visitor hasn't allowed measurement (consent.ts, batch 12).
 *   - Any runtime error occurs inside the call (wrapped in try/catch).
 *
 * Do NOT capture PII as props (no user IDs, emails, content text, etc.).
 */
import { track as vercelTrack } from '@vercel/analytics';
import { hasMeasurementConsent } from './consent';

export type AnalyticsEvent =
  | 'signup'
  | 'pin_created'
  | 'itinerary_generated'
  | 'itinerary_saved'
  | 'itinerary_day_regenerated'
  | 'trip_stop_planned'
  | 'trip_day_edited'
  | 'trip_day_rated'
  | 'trip_shared'
  | 'trip_copied'
  | 'follow_added'
  | 'pin_reported'
  | 'pin_shared'
  | 'app_install_prompt'
  | 'places_imported'
  | 'trip_list_created'
  | 'trip_planned_from_list'
  | 'push_enabled';

export function track(
  event: AnalyticsEvent,
  props?: Record<string, string | number | boolean>,
): void {
  if (!hasMeasurementConsent()) return;
  try {
    vercelTrack(event, props ?? {});
  } catch {
    // Analytics failures must never surface to the user.
  }
}
