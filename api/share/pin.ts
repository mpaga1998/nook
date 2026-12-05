import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initSupabase } from '../lib/supabaseServer.js';
import { captureApiError } from '../lib/sentryServer.js';
import { createLogger } from '../lib/log.js';
import { renderPinSharePage, SITE_ORIGIN, type SharedPin } from '../lib/sharePage.js';

/**
 * GET /p/:id (rewritten to /api/share/pin?id=:id in vercel.json)
 *
 * A shareable pin link: returns a tiny HTML page whose Open Graph tags give
 * WhatsApp, iMessage, Telegram etc. a preview with the pin's title, text and
 * photo, then sends the visitor to /map?pin=:id. Hidden pins and unknown ids
 * get the generic nook preview and land on the map.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOST_RE = /^[a-z0-9.-]+(:\d+)?$/i;

function requestOrigin(req: VercelRequest): string {
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
  if (!HOST_RE.test(host)) return SITE_ORIGIN;
  const local = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  return `${local ? 'http' : 'https'}://${host}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const log = createLogger(req);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).end();
    return;
  }

  const id = typeof req.query.id === 'string' ? req.query.id : '';
  let pin: SharedPin | null = null;

  if (UUID_RE.test(id)) {
    try {
      const supabase = initSupabase();
      const { data, error } = await supabase
        .from('pins')
        .select('id, title, description, image_urls')
        .eq('id', id)
        .eq('is_hidden', false)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        pin = { id: data.id, title: data.title, description: data.description, imageUrls: data.image_urls };
      }
    } catch (err) {
      // A broken preview must never block the visitor: log and fall through
      // to the generic page, which still redirects to the map.
      captureApiError(err);
      log.error({ err }, 'share/pin lookup failed');
    }
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600');
  res.status(200).send(renderPinSharePage(pin, requestOrigin(req)));
}
