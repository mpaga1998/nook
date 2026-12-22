/**
 * Moves an open app to the newest version.
 *
 * The service worker installs a new version in the background, but the page
 * keeps running the old code until it is loaded again, which on a phone can
 * take days. So look for a new version when the app comes back into view, and
 * load it when the user next goes to another page, where nothing they are
 * typing is lost.
 */
const LOOK_EVERY_MS = 10 * 60 * 1000;

let ready = false;

export function watchForUpdates(): void {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  // On a first visit there is no old version to replace.
  let replaces = Boolean(sw.controller);
  sw.addEventListener('controllerchange', () => {
    if (replaces) ready = true;
    replaces = true;
  });

  // Loading the page has just looked.
  let looked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - looked < LOOK_EVERY_MS) return;
    looked = Date.now();
    // Offline, or the browser refused: try again later.
    sw.getRegistration().then((r) => r?.update()).catch(() => {});
  });
}

/** True once when a new version is waiting for the page to load again. */
export function takeUpdate(): boolean {
  const was = ready;
  ready = false;
  return was;
}
