import type { VercelRequest, VercelResponse } from '@vercel/node';
import { initSupabase } from '../lib/supabaseServer.js';
import { captureApiError } from '../lib/sentryServer.js';
import { createLogger } from '../lib/log.js';
import {
  renderPinSharePage,
  renderTripSharePage,
  SITE_ORIGIN,
  type SharedPin,
  type SharedTrip,
} from '../lib/sharePage.js';

/**
 * Shareable links with a preview card (rewrites in vercel.json):
 *   GET /p/:id → /api/share/page?type=pin&id=:id   → then /map?pin=:id
 *   GET /t/:id → /api/share/page?type=trip&id=:id  → then /trip/:id
 *
 * Returns a tiny HTML page whose Open Graph tags give WhatsApp, iMessage,
 * Telegram etc. a preview, then sends the visitor into the app. Hidden pins,
 * private trips and unknown ids get the generic nook preview. One function
 * serves both kinds to stay inside the Vercel plan's function count.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOST_RE = /^[a-z0-9.-]+(:\d+)?$/i;

function requestOrigin(req: VercelRequest): string {
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
  if (!HOST_RE.test(host)) return SITE_ORIGIN;
  const local = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  return `${local ? 'http' : 'https'}://${host}`;
}

async function findPin(id: string): Promise<SharedPin | null> {
  const { data, error } = await initSupabase()
    .from('pins')
    .select('id, title, description, image_urls')
    .eq('id', id)
    .eq('is_hidden', false)
    .maybeSingle();
  if (error) throw error;
  return data ? { id: data.id, title: data.title, description: data.description, imageUrls: data.image_urls } : null;
}

async function findTrip(id: string): Promise<SharedTrip | null> {
  const { data, error } = await initSupabase()
    .from('itineraries')
    .select('id, title, markdown_content, arrival_location, start_date, end_date')
    .eq('id', id)
    .eq('is_public', true)
    .maybeSingle();
  if (error) throw error;
  return data
    ? {
        id: data.id,
        title: data.title,
        markdown: data.markdown_content,
        arrivalLocation: data.arrival_location,
        startDate: data.start_date,
        endDate: data.end_date,
      }
    : null;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const log = createLogger(req);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).end();
    return;
  }

  const type = req.query.type === 'trip' ? 'trip' : 'pin';
  const id = typeof req.query.id === 'string' ? req.query.id : '';
  const origin = requestOrigin(req);
  let html: string;

  try {
    if (type === 'trip') html = renderTripSharePage(UUID_RE.test(id) ? await findTrip(id) : null, origin);
    else html = renderPinSharePage(UUID_RE.test(id) ? await findPin(id) : null, origin);
  } catch (err) {
    // A broken preview must never block the visitor: log and fall back to
    // the generic page, which still sends them into the app.
    captureApiError(err);
    log.error({ err, type }, 'share page lookup failed');
    html = type === 'trip' ? renderTripSharePage(null, origin) : renderPinSharePage(null, origin);
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600');
  res.status(200).send(html);
}
