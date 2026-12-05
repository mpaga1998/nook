/**
 * HTML for a shared pin link (/p/:id). Chat apps and social sites read the
 * Open Graph tags for the link preview; people are sent straight on to the
 * pin on the map. Pure, so it is unit-tested without a server.
 */

export const SITE_ORIGIN = 'https://travel-buddy-ruddy.vercel.app';
const DEFAULT_IMAGE = `${SITE_ORIGIN}/og-image.png`;
const DESCRIPTION_MAX = 160;

export interface SharedPin {
  id: string;
  title: string;
  description: string | null;
  imageUrls: string[] | null;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shorten(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Where a shared pin link sends people inside the app. */
export function pinMapPath(pinId: string): string {
  return `/map?pin=${encodeURIComponent(pinId)}`;
}

/** Only https images can be used as a preview; anything else gets the logo card. */
function previewImage(urls: string[] | null): string {
  const first = urls?.find((u) => /^https:\/\//i.test(u));
  return first ?? DEFAULT_IMAGE;
}

export function renderPinSharePage(pin: SharedPin | null, origin: string = SITE_ORIGIN): string {
  const target = pin ? pinMapPath(pin.id) : '/map';
  const title = pin ? `${pin.title} · nook` : 'nook · hidden corners from real travelers';
  const description = pin?.description?.trim()
    ? shorten(pin.description, DESCRIPTION_MAX)
    : 'Hidden corners, shared by travelers who actually went.';
  const image = pin ? previewImage(pin.imageUrls) : DEFAULT_IMAGE;
  const url = pin ? `${origin}/p/${encodeURIComponent(pin.id)}` : `${origin}/map`;

  const t = escapeHtml(title);
  const d = escapeHtml(description);
  const i = escapeHtml(image);
  const u = escapeHtml(url);
  const to = escapeHtml(target);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${t}</title>
<meta name="description" content="${d}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="nook" />
<meta property="og:title" content="${t}" />
<meta property="og:description" content="${d}" />
<meta property="og:url" content="${u}" />
<meta property="og:image" content="${i}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${t}" />
<meta name="twitter:description" content="${d}" />
<meta name="twitter:image" content="${i}" />
<link rel="canonical" href="${u}" />
<meta http-equiv="refresh" content="0; url=${to}" />
</head>
<body>
<p><a href="${to}">Open ${t} on the map</a></p>
<script>location.replace(${JSON.stringify(target)});</script>
</body>
</html>`;
}
