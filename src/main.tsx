import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import * as Sentry from '@sentry/react'
import './index.css'
import { watchForUpdates } from './lib/appUpdate'
import App from './App.tsx'
import { listenForInstallPrompt } from './lib/installHint'
import { ConsentBanner } from './components/ConsentBanner'
import { onConsentChange } from './lib/consent'

listenForInstallPrompt();

// Sentry starts only after the visitor allows measurement (ConsentBanner,
// batch 12). Choosing "No thanks" later closes it for the rest of the visit.
const _sentryDsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
let _sentryStarted = false;
function startSentry(): void {
  if (_sentryStarted) return;
  if (!_sentryDsn) {
    console.info('[Sentry] VITE_SENTRY_DSN not set — error tracking disabled.');
    return;
  }
  _sentryStarted = true;
  Sentry.init({
    dsn: _sentryDsn,
    environment: import.meta.env.MODE,
    tracesSampleRate: 0.1,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,

    // Drop known-noise sources before they leave the browser. Saves event
    // quota and stops the on-call email storm. Add patterns here as new
    // false-positive classes show up in the dashboard.
    denyUrls: [
      // Vercel preview-deploy Toolbar / Live Feedback injection.
      // Errors thrown inside this script aren't ours — Vercel's
      // collaboration toolbar tries Array.from() on undefined, etc.,
      // particularly on niche browsers (Ecosia Android).
      /\/_next-live\/feedback\//,
      /vercel\.live/,
      // Browser extensions inject scripts that often throw inside our
      // event handlers. Anything from chrome-extension:// or
      // moz-extension:// is not our code.
      /^chrome-extension:\/\//,
      /^moz-extension:\/\//,
      /^safari-extension:\/\//,
    ],
    ignoreErrors: [
      // The specific Vercel-toolbar bubble-through we caught on
      // 2026-05-05. Defensive — should already be filtered by denyUrls.
      /undefined is not iterable.*Symbol\.iterator/,
      // ResizeObserver noise — fires on layout thrash, never actionable.
      /ResizeObserver loop limit exceeded/,
      /ResizeObserver loop completed with undelivered notifications/,
      // Generic unhandled-promise wrapper from third-party scripts.
      /Non-Error promise rejection captured/,
      // supabase-js navigator.locks: a concurrent auth call (token refresh,
      // getSession in another tab) steals the lock and the loser rejects.
      // Harmless; first seen after account deletion (JAVASCRIPT-REACT-5).
      /Lock broken by another request with the 'steal' option/,
    ],
  });
}
onConsentChange((choice) => {
  if (choice !== 'all' && _sentryStarted) {
    void Sentry.getClient()?.close();
    _sentryStarted = false;
  }
});

// After a deploy, a tab (or the PWA's cached shell) can still run the old
// build and ask for code chunks the new deploy no longer has. Vite fires
// vite:preloadError when such an import fails; reload once so the browser
// picks up the current build instead of showing a broken or blank page.
// The session flag stops a reload loop if the chunk is missing for another
// reason (it is cleared once the app has run for a few seconds).
const CHUNK_RELOAD_KEY = 'nook_chunk_reload';
window.addEventListener('vite:preloadError', (event) => {
  if (sessionStorage.getItem(CHUNK_RELOAD_KEY)) return;
  sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
  event.preventDefault();
  window.location.reload();
});
window.setTimeout(() => sessionStorage.removeItem(CHUNK_RELOAD_KEY), 10_000);
watchForUpdates();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <ConsentBanner onAllow={startSentry} />
  </StrictMode>,
)
