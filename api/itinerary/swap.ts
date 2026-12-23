import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors } from '../lib/cors.js';
import { createLogger } from '../lib/log.js';
import { moderateText, MODERATION_REJECTION_MESSAGE } from '../lib/moderation.js';
import { enforceRateLimit, SWAP_RATE_LIMIT } from '../lib/rateLimit.js';
import { requireAuth } from '../lib/requireAuth.js';
import { captureApiError } from '../lib/sentryServer.js';
import { parseSwap, swapOptions } from '../lib/swapPlaces.js';
import { validateBodySize } from '../lib/validateBodySize.js';

/** Other places for one stop or meal of a planned day. */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applyCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const user = await requireAuth(req, res);
  if (!user) return;
  if (!validateBodySize(req, res)) return;
  const request = parseSwap(req.body);
  if ('error' in request) {
    res.status(400).json({ error: request.error });
    return;
  }
  if (!(await enforceRateLimit(user.id, res, SWAP_RATE_LIMIT))) return;

  const log = createLogger(req);
  try {
    if (request.wish && (await moderateText(request.wish)).flagged) {
      res.status(400).json({ error: MODERATION_REJECTION_MESSAGE });
      return;
    }
    const started = Date.now();
    const options = await swapOptions(request);
    log.info({ userId: user.id, pins: options.pins.length, ideas: options.ideas.length, durationMs: Date.now() - started }, 'SWAP: Options found');
    res.status(200).json(options);
  } catch (error) {
    log.error({ err: error instanceof Error ? error.message : error }, 'SWAP: Failed');
    captureApiError(error, { userId: user.id });
    res.status(500).json({ error: 'Could not find other places. Try again.' });
  }
}
