/**
 * Batch 9: the installed app is a share target (manifest `share_target`).
 *
 * Android's share sheet POSTs to /share-target. The service worker
 * (public/share-target-sw.js) answers it: a shared image goes into the
 * `nook-share-target` cache and the app opens /share?image=1; shared text
 * and links open /share?title=&text=&url=. Without a service worker the
 * POST reaches api/share/page, which redirects the same way (links only).
 *
 * /share then hands off to the map: /map?import=<link> or
 * /map?import=screenshot, which opens the import dialog.
 */

export const SHARE_CACHE = 'nook-share-target';
export const SHARED_IMAGE_KEY = '/share-target/image';
export const SCREENSHOT_IMPORT = 'screenshot';

const URL_RE = /https?:\/\/[^\s<>"']+/i;

/** The first http(s) link in what was shared. Apps put it in `url` or inside `text`. */
export function findSharedLink(fields: { title?: string | null; text?: string | null; url?: string | null }): string | null {
  for (const value of [fields.url, fields.text, fields.title]) {
    if (!value) continue;
    const match = value.match(URL_RE);
    if (match) return match[0].replace(/[).,!?]+$/, '');
  }
  return null;
}

/** Where /share sends the user. */
export function shareTargetDestination(params: URLSearchParams): string {
  if (params.get('image') === '1') return importMapPath(SCREENSHOT_IMPORT);
  const link = findSharedLink({ title: params.get('title'), text: params.get('text'), url: params.get('url') });
  return importMapPath(link ?? '');
}

/** /map with the import dialog open; `value` is a link, "screenshot", or "" (empty dialog). */
export function importMapPath(value: string): string {
  return `/map?import=${encodeURIComponent(value)}`;
}

/** Take the image the share sheet handed over, once. Null if there is none. */
export async function takeSharedImage(): Promise<Blob | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const res = await cache.match(SHARED_IMAGE_KEY);
    if (!res) return null;
    const blob = await res.blob();
    await cache.delete(SHARED_IMAGE_KEY);
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}
