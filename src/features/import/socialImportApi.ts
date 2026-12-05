/**
 * B2.1: Client-side wrapper for POST /api/social/extract.
 *
 * Mirrors the pattern used by itineraryApi.ts — attaches the Supabase JWT
 * and deserialises the response into typed objects.
 */

import { supabase } from '../../lib/supabaseClient';
import { imageToDataUrl } from './screenshotImage';

// ── Types (mirrors api/lib/extractPlaces.ts — kept separate to avoid
//    importing server-side code into the browser bundle) ──────────────────────

export type SocialPlaceType =
  | 'food'
  | 'sight'
  | 'nightlife'
  | 'shop'
  | 'transport'
  | 'accommodation'
  | 'other';

export type SocialConfidence = 'high' | 'medium' | 'low';

export interface SocialCandidate {
  name: string;
  lat: number;
  lng: number;
  type: SocialPlaceType;
  context: string;
  confidence: SocialConfidence;
  city?: string;
}

export interface SocialAttribution {
  sourceUrl: string;
  author?: string;
  thumbnailUrl?: string;
}

export interface SocialExtractResult {
  candidates: SocialCandidate[];
  platform: string;
  attribution: SocialAttribution;
}

// ── Error class ───────────────────────────────────────────────────────────────

export class PlatformUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlatformUnavailableError';
  }
}

// ── API call ──────────────────────────────────────────────────────────────────

/**
 * Extract places from a public social URL.
 *
 * Throws `PlatformUnavailableError` for platforms that require auth the app
 * doesn't have (currently Instagram). Throws a plain `Error` for other
 * failures (network, rate limit, moderation rejection, etc.).
 */
export async function extractFromUrl(url: string): Promise<SocialExtractResult> {
  return postExtract({ url }, { sourceUrl: url });
}

/**
 * Batch 9: extract places from a screenshot (Instagram post, Story, Reel...).
 * The image is resized on the device first and is not stored anywhere.
 */
export async function extractFromScreenshot(image: Blob): Promise<SocialExtractResult> {
  const dataUrl = await imageToDataUrl(image);
  return postExtract({ image: dataUrl }, { sourceUrl: '' });
}

async function postExtract(
  body: { url: string } | { image: string },
  fallbackAttribution: SocialAttribution,
): Promise<SocialExtractResult> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('You need to be signed in to import links.');

  const res = await fetch('/api/social/extract', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  if (res.status === 413) throw new Error('That image is too big. Try a smaller screenshot.');

  const data = (await res.json().catch(() => ({ success: false }))) as {
    success: boolean;
    candidates?: SocialCandidate[];
    platform?: string;
    attribution?: SocialAttribution;
    error?: string;
    platformUnavailable?: boolean;
  };

  if (!res.ok || !data.success) {
    const msg = data.error ?? "Couldn't find places in that. Try again in a moment.";
    if (data.platformUnavailable) throw new PlatformUnavailableError(msg);
    throw new Error(msg);
  }

  return {
    candidates: data.candidates ?? [],
    platform: data.platform ?? 'unknown',
    attribution: data.attribution ?? fallbackAttribution,
  };
}
