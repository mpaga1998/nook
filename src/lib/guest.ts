import { toast } from "sonner";

/**
 * Signed-out visitors can browse the map and profiles. Anything that writes
 * (save, like, comment, report, add a pin, plan a trip) asks them to sign in
 * first, then brings them back to where they were.
 */

/** /signin URL that returns to `next` (the current page by default) after sign-in. */
export function signInPath(next?: string): string {
  const target =
    next ?? (typeof window !== "undefined" ? window.location.pathname + window.location.search : "/");
  return `/signin?next=${encodeURIComponent(target)}`;
}

/**
 * Only same-site paths are allowed as a post-sign-in target, so a crafted
 * link can't send people to another site.
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (raw.startsWith("/signin")) return "/";
  return raw;
}

/**
 * Toast asking a guest to sign in for `action` ("save places", ...).
 * `go` navigates in-app when the caller has a router; without one (the pin
 * popup is a separate React root) it falls back to a normal page load.
 */
export function promptSignIn(action: string, go?: (path: string) => void): void {
  toast(`Sign in to ${action}`, {
    id: "guest-sign-in",
    description: "Browsing is free. An account lets you save, pin and plan.",
    action: {
      label: "Sign in",
      onClick: () => {
        const path = signInPath();
        if (go) go(path);
        else window.location.assign(path);
      },
    },
  });
}
