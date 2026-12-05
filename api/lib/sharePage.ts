/**
 * HTML for shared links: a pin (/p/:id) or a public trip (/t/:id). Chat apps
 * and social sites read the Open Graph tags for the link preview; people are
 * sent straight on into the app. Pure, so it is unit-tested without a server.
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

interface SharePageParts {
  title: string;
  description: string;
  image: string;
  url: string;
  /** In-app path the visitor is sent to (built from ids, never free text). */
  target: string;
  linkText: string;
}

function renderSharePage(p: SharePageParts): string {
  const t = escapeHtml(p.title);
  const d = escapeHtml(p.description);
  const i = escapeHtml(p.image);
  const u = escapeHtml(p.url);
  const to = escapeHtml(p.target);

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
<p><a href="${to}">${escapeHtml(p.linkText)}</a></p>
<script>location.replace(${JSON.stringify(p.target)});</script>
</body>
</html>`;
}

export function renderPinSharePage(pin: SharedPin | null, origin: string = SITE_ORIGIN): string {
  const title = pin ? `${pin.title} · nook` : 'nook · hidden corners from real travelers';
  return renderSharePage({
    title,
    description: pin?.description?.trim()
      ? shorten(pin.description, DESCRIPTION_MAX)
      : 'Hidden corners, shared by travelers who actually went.',
    image: pin ? previewImage(pin.imageUrls) : DEFAULT_IMAGE,
    url: pin ? `${origin}/p/${encodeURIComponent(pin.id)}` : `${origin}/map`,
    target: pin ? pinMapPath(pin.id) : '/map',
    linkText: `Open ${title} on the map`,
  });
}

// ── Trips ───────────────────────────────────────────────────────────────────

export interface SharedTrip {
  id: string;
  title: string;
  markdown: string;
  arrivalLocation: string | null;
  startDate: string | null;
  endDate: string | null;
}

/** Where a shared trip link sends people inside the app. */
export function tripPagePath(tripId: string): string {
  return `/trip/${encodeURIComponent(tripId)}`;
}

/** Markdown inline syntax to plain text: links keep their label. */
function plainText(md: string): string {
  return md
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`>#|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The summary under the title, before the first `##` day. */
export function tripSummary(markdown: string): string {
  const intro: string[] = [];
  for (const line of markdown.split('\n')) {
    if (/^##(?!#)/.test(line)) break;
    if (/^#\s/.test(line) || !line.trim()) continue;
    intro.push(line);
  }
  return plainText(intro.join(' '));
}

export function tripDayCount(startDate: string | null, endDate: string | null): number | null {
  if (!startDate || !endDate) return null;
  const ms = Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.round(ms / 86_400_000) + 1;
}

export function renderTripSharePage(trip: SharedTrip | null, origin: string = SITE_ORIGIN): string {
  if (!trip) {
    return renderSharePage({
      title: 'nook · trip plans from real travelers',
      description: 'Plan a trip around hidden corners other travelers loved.',
      image: DEFAULT_IMAGE,
      url: `${origin}/`,
      target: '/',
      linkText: 'Open nook',
    });
  }
  const days = tripDayCount(trip.startDate, trip.endDate);
  const city = trip.arrivalLocation?.split(',')[0]?.trim();
  const lead = [days ? `${days}-day trip` : 'Trip', city ? `in ${city}` : ''].filter(Boolean).join(' ');
  const summary = tripSummary(trip.markdown);
  const title = `${trip.title} · nook`;
  return renderSharePage({
    title,
    description: shorten(summary ? `${lead}. ${summary}` : `${lead}, planned on nook.`, DESCRIPTION_MAX),
    image: DEFAULT_IMAGE,
    url: `${origin}/t/${encodeURIComponent(trip.id)}`,
    target: tripPagePath(trip.id),
    linkText: `Open ${title}`,
  });
}

// ── Batch 9: share target fallback ───────────────────────────────────────────

const SHARE_FIELDS = ['title', 'text', 'url'] as const;
const MAX_SHARE_FIELD = 2000;

/**
 * Pull the text fields out of a multipart/form-data share-sheet POST.
 * Files are ignored (the service worker handles images; this fallback runs
 * only when it isn't installed yet). Exported for unit testing.
 */
export function parseShareForm(raw: string, contentType: string): Record<string, string> {
  const out: Record<string, string> = {};
  const boundary = /boundary="?([^";]+)"?/i.exec(contentType)?.[1];
  if (boundary) {
    for (const part of raw.split(`--${boundary}`)) {
      const header = /^\r?\n([\s\S]*?)\r?\n\r?\n/.exec(part);
      if (!header) continue;
      const name = /name="([^"]+)"/i.exec(header[1])?.[1];
      if (!name || /filename=/i.test(header[1])) continue;
      if (!(SHARE_FIELDS as readonly string[]).includes(name)) continue;
      const value = part.slice(header[0].length).replace(/\r?\n$/, '');
      if (value) out[name] = Buffer.from(value, 'latin1').toString('utf8').slice(0, MAX_SHARE_FIELD);
    }
    return out;
  }
  // application/x-www-form-urlencoded
  const params = new URLSearchParams(raw);
  for (const name of SHARE_FIELDS) {
    const value = params.get(name);
    if (value) out[name] = value.slice(0, MAX_SHARE_FIELD);
  }
  return out;
}

/** /share?title=&text=&url= for the fields that were shared. */
export function shareRedirectPath(fields: Record<string, string>): string {
  const params = new URLSearchParams();
  for (const name of SHARE_FIELDS) if (fields[name]) params.set(name, fields[name]);
  const qs = params.toString();
  return qs ? `/share?${qs}` : '/share';
}
