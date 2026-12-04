import type { VercelRequest, VercelResponse } from '@vercel/node';
import dotenv from 'dotenv';
import { requireAuth } from './lib/requireAuth.js';
import { validateBodySize } from './lib/validateBodySize.js';
import { moderateText } from './lib/moderation.js';
import { captureApiError } from './lib/sentryServer.js';
import { applyCors } from './lib/cors.js';
import { createLogger } from './lib/log.js';
import { enforceRateLimit, MODERATE_RATE_LIMIT } from './lib/rateLimit.js';

dotenv.config();

/**
 * POST /api/moderate
 *
 * Run user-supplied text through the OpenAI moderation endpoint and return
 * { flagged, categories }. Used by the client-side pin-creation flow because
 * pins are inserted directly via Supabase from the browser — there is no
 * server-side insert hook to plug into, so the client pre-flights the text
 * here before it calls createPin().
 *
 * Itinerary generation runs moderation inline in api/itinerary.ts — no
 * separate round-trip needed for that path.
 *
 * Auth + body-size guards mirror the other handlers. The rate limit (F8) is
 * deliberately loose: moderation is free, but an open loop against it could
 * still get our OpenAI key throttled for every user.
 */
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  applyCors(req, res, { methods: 'POST, OPTIONS', headers: 'Authorization, Content-Type' });

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }

  // 🔐 Verify JWT — anonymous requests don't get to spend our moderation
  // budget, modest as it is.
  const user = await requireAuth(req, res);
  if (!user) return;

  // 📦 Body-size cap. Same 100KB ceiling as the itinerary route.
  if (!validateBodySize(req, res)) return;

  if (!(await enforceRateLimit(user.id, res, MODERATE_RATE_LIMIT))) return;

  const body = (req.body ?? {}) as { text?: unknown };
  const text = typeof body.text === 'string' ? body.text : '';

  // Empty input is allowed by definition — short-circuit, no API call.
  if (!text.trim()) {
    res.status(200).json({ success: true, flagged: false, categories: [] });
    return;
  }

  try {
    const { flagged, categories } = await moderateText(text);
    res.status(200).json({ success: true, flagged, categories: categories ?? [] });
  } catch (err) {
    captureApiError(err);
    createLogger(req).error({ err }, 'MODERATE: handler error');
    res.status(500).json({ success: false, error: 'Moderation check failed' });
  }
}
