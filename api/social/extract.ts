/**
 * B1.2: POST /api/social/extract
 *
 * Accepts a public social post URL, fetches its caption via oEmbed (Tier 1),
 * runs the LLM place extractor, geocodes each candidate, and returns a ranked
 * list the frontend uses to confirm / edit before saving to the user's map.
 *
 * Guard stack (mirrors api/itinerary.ts):
 *   CORS → OPTIONS short-circuit → requireAuth → validateBodySize →
 *   enforceRateLimit → moderateText → fetchSocialMetadata →
 *   extractAndGeocodeSocialPlaces → respond
 *
 * B0.1 attribution: sourceUrl + author are always included in the response
 * so the frontend can display and store them alongside any saved place.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors } from '../lib/cors.js';
import { requireAuth } from '../lib/requireAuth.js';
import { validateBodySize } from '../lib/validateBodySize.js';
import {
  enforceRateLimit,
  SOCIAL_EXTRACT_RATE_LIMIT,
} from '../lib/rateLimit.js';
import {
  moderateImage,
  moderateText,
  MODERATION_REJECTION_MESSAGE,
} from '../lib/moderation.js';
import { MAX_BODY_BYTES } from '../lib/validateBodySize.js';
import {
  isValidImageDataUrl,
  profileUrl,
  readScreenshot,
  SCREENSHOT_MAX_BODY_BYTES,
} from '../lib/screenshotRead.js';
import { captureApiError } from '../lib/sentryServer.js';
import { createLogger } from '../lib/log.js';
import {
  fetchSocialMetadata,
  PlatformUnavailableError,
  UnsupportedPlatformError,
} from '../lib/socialFetch.js';
import {
  extractAndGeocodeSocialPlaces,
  type SocialCandidate,
} from '../lib/extractPlaces.js';

interface SocialExtractResponse {
  success: boolean;
  candidates?: SocialCandidate[];
  platform?: string;
  /** Attribution fields — must be shown / stored with any saved place. */
  attribution?: {
    sourceUrl: string;
    author?: string;
    thumbnailUrl?: string;
  };
  error?: string;
  /** True when the platform requires credentials we don't have (Instagram). */
  platformUnavailable?: boolean;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  applyCors(req, res);
  const log = createLogger(req);

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ success: false, error: 'Method not allowed' } satisfies SocialExtractResponse);
    return;
  }

  // 🔐 Auth
  const user = await requireAuth(req, res);
  if (!user) return;

  // 📦 Body size guard: screenshots get a bigger cap, everything else the usual 100 KB.
  const hasImage = typeof (req.body as { image?: unknown } | undefined)?.image === 'string';
  if (!validateBodySize(req, res, hasImage ? SCREENSHOT_MAX_BODY_BYTES : MAX_BODY_BYTES)) return;

  // 🚦 Rate limit (lower cap than itinerary — 20/hr)
  if (!(await enforceRateLimit(user.id, res, SOCIAL_EXTRACT_RATE_LIMIT))) return;

  // ── Parse + validate body ─────────────────────────────────────────────────
  const { url, image } = (req.body ?? {}) as { url?: unknown; image?: unknown };

  if (image !== undefined) {
    await handleScreenshot(image, user.id, res, log);
    return;
  }

  if (!url || typeof url !== 'string') {
    res.status(400).json({
      success: false,
      error: '`url` is required and must be a string.',
    } satisfies SocialExtractResponse);
    return;
  }

  // Basic URL format check before hitting any external service.
  try {
    new URL(url);
  } catch {
    res.status(400).json({
      success: false,
      error: 'Invalid URL — please paste the full link including https://.',
    } satisfies SocialExtractResponse);
    return;
  }

  log.info({ userId: user.id, url }, 'SOCIAL_EXTRACT: Request received');

  try {
    // ── 1. Fetch social metadata (oEmbed) ─────────────────────────────────
    const metadata = await fetchSocialMetadata(url);
    log.info(
      { platform: metadata.platform, captionLen: metadata.caption.length },
      'SOCIAL_EXTRACT: Metadata fetched'
    );

    // ── 2. Moderate caption before spending LLM tokens ────────────────────
    if (metadata.caption.trim()) {
      const moderation = await moderateText(metadata.caption);
      if (moderation.flagged) {
        log.warn(
          { userId: user.id, categories: moderation.categories },
          'SOCIAL_EXTRACT: Caption rejected by moderation'
        );
        res.status(400).json({
          success: false,
          error: MODERATION_REJECTION_MESSAGE,
        } satisfies SocialExtractResponse);
        return;
      }
    }

    // ── 3. Nothing to extract ─────────────────────────────────────────────
    if (!metadata.caption.trim()) {
      log.info('SOCIAL_EXTRACT: Caption empty — returning 0 candidates');
      res.status(200).json({
        success: true,
        candidates: [],
        platform: metadata.platform,
        attribution: {
          sourceUrl: metadata.sourceUrl,
          author: metadata.author,
          thumbnailUrl: metadata.thumbnailUrl,
        },
      } satisfies SocialExtractResponse);
      return;
    }

    // ── 4. Extract + geocode ──────────────────────────────────────────────
    const candidates = await extractAndGeocodeSocialPlaces(metadata.caption);
    log.info(
      { count: candidates.length, platform: metadata.platform },
      'SOCIAL_EXTRACT: Done'
    );

    const response: SocialExtractResponse = {
      success: true,
      candidates,
      platform: metadata.platform,
      attribution: {
        sourceUrl: metadata.sourceUrl,
        author: metadata.author,
        thumbnailUrl: metadata.thumbnailUrl,
      },
    };
    res.status(200).json(response);
  } catch (err) {
    // ── Platform-specific errors ──────────────────────────────────────────
    if (err instanceof PlatformUnavailableError) {
      log.info({ platform: err.platform }, 'SOCIAL_EXTRACT: Platform unavailable');
      res.status(422).json({
        success: false,
        error: err.message,
        platform: err.platform,
        platformUnavailable: true,
      } satisfies SocialExtractResponse);
      return;
    }

    if (err instanceof UnsupportedPlatformError) {
      log.info('SOCIAL_EXTRACT: Unsupported platform');
      res.status(422).json({
        success: false,
        error: err.message,
      } satisfies SocialExtractResponse);
      return;
    }

    // ── Unexpected error ──────────────────────────────────────────────────
    log.error(
      { err: err instanceof Error ? err.message : err },
      'SOCIAL_EXTRACT: Unexpected error'
    );
    captureApiError(err, { userId: user.id });

    res.status(500).json({
      success: false,
      error: 'Failed to extract places from this link. The post may be private or the platform may be temporarily unavailable.',
    } satisfies SocialExtractResponse);
  }
}

/**
 * Batch 9: { image: dataUrl } — read a screenshot (Instagram post, Story,
 * Reel, any app), then run its text through the caption extractor.
 * The image is never stored.
 */
async function handleScreenshot(
  image: unknown,
  userId: string,
  res: VercelResponse,
  log: ReturnType<typeof createLogger>,
): Promise<void> {
  if (!isValidImageDataUrl(image)) {
    res.status(400).json({
      success: false,
      error: 'That image could not be read. Try a JPEG or PNG screenshot.',
    } satisfies SocialExtractResponse);
    return;
  }

  try {
    const moderation = await moderateImage(image);
    if (moderation.flagged) {
      log.warn({ userId, categories: moderation.categories }, 'SOCIAL_EXTRACT: Screenshot rejected by moderation');
      res.status(400).json({ success: false, error: MODERATION_REJECTION_MESSAGE } satisfies SocialExtractResponse);
      return;
    }

    const reading = await readScreenshot(image);
    log.info({ app: reading.app, textLen: reading.text.length }, 'SOCIAL_EXTRACT: Screenshot read');
    const attribution = { sourceUrl: profileUrl(reading.app, reading.author), author: reading.author };
    const platform = reading.app === 'other' ? 'screenshot' : reading.app;

    if (reading.text) {
      const textCheck = await moderateText(reading.text);
      if (textCheck.flagged) {
        res.status(400).json({ success: false, error: MODERATION_REJECTION_MESSAGE } satisfies SocialExtractResponse);
        return;
      }
    }

    const candidates = reading.text ? await extractAndGeocodeSocialPlaces(reading.text) : [];
    log.info({ count: candidates.length, platform }, 'SOCIAL_EXTRACT: Screenshot done');
    res.status(200).json({ success: true, candidates, platform, attribution } satisfies SocialExtractResponse);
  } catch (err) {
    log.error({ err: err instanceof Error ? err.message : err }, 'SOCIAL_EXTRACT: Screenshot failed');
    captureApiError(err, { userId });
    res.status(500).json({
      success: false,
      error: "Couldn't read that screenshot. Try again in a moment.",
    } satisfies SocialExtractResponse);
  }
}
