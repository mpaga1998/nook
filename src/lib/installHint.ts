/**
 * Batch 9: "Install nook" hint on home.
 *
 * Android/desktop Chrome fire `beforeinstallprompt` once, early, so it is
 * captured at startup (main.tsx) and replayed when the person taps Install.
 * iOS Safari has no prompt: the hint explains Share → Add to Home Screen.
 */

const DISMISS_KEY = 'nook_install_hint_dismissed';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

export type InstallKind = 'prompt' | 'ios' | null;

/** Call once at startup. */
export function listenForInstallPrompt(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    markInstallHintDismissed();
    listeners.forEach((fn) => fn());
  });
}

export function onInstallPromptChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** iPhone/iPad Safari (iPadOS reports itself as a Mac with touch). Exported for tests. */
export function isIosSafari(ua: string, maxTouchPoints = 0): boolean {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  // Chrome/Firefox/Edge on iOS can't add to the home screen from their own menu the same way.
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

/** Which hint to show now, or null. */
export function installHintKind(): InstallKind {
  if (typeof window === 'undefined' || isStandalone() || isInstallHintDismissed()) return null;
  if (deferred) return 'prompt';
  if (isIosSafari(navigator.userAgent, navigator.maxTouchPoints)) return 'ios';
  return null;
}

/** Show the browser's install dialog. Resolves true when installed. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  deferred = null;
  await event.prompt();
  const { outcome } = await event.userChoice;
  listeners.forEach((fn) => fn());
  return outcome === 'accepted';
}

export function isInstallHintDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

export function markInstallHintDismissed(): void {
  try {
    localStorage.setItem(DISMISS_KEY, '1');
  } catch {
    /* private mode: the hint may show again, which is harmless */
  }
}
