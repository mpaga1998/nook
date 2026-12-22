/**
 * Batch 9: screenshot import.
 *
 * Instagram has no public caption API, and many people find places in
 * Stories or Reels they can't link to. They can share or upload a
 * screenshot instead: a vision model reads the caption, location tag,
 * on-image text and the poster's handle, and that text then runs through the
 * same place extractor as a TikTok caption.
 *
 * The image is used for this one request only. It is not stored.
 */

import OpenAI from 'openai';
import { logger } from './log.js';
import { openaiModel } from './models.js';

let client: OpenAI | null = null;
function openai(): OpenAI {
  client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return client;
}

/** Client resizes to ≤1600 px JPEG (~200–600 KB). 1.5 MB of base64 leaves headroom. */
export const MAX_IMAGE_DATA_URL_CHARS = 1_500_000;
/** Body cap for a screenshot request (data URL plus a little JSON). */
export const SCREENSHOT_MAX_BODY_BYTES = MAX_IMAGE_DATA_URL_CHARS + 4 * 1024;

const DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export type ScreenshotApp = 'instagram' | 'tiktok' | 'pinterest' | 'other';

export interface ScreenshotReading {
  app: ScreenshotApp;
  /** Poster's handle without "@", when visible. */
  author?: string;
  /** Caption, location tag and on-image text, ready for the place extractor. */
  text: string;
}

/** True for a base64 JPEG/PNG/WebP data URL under the size cap. */
export function isValidImageDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_IMAGE_DATA_URL_CHARS &&
    DATA_URL_RE.test(value)
  );
}

const SYSTEM =
  'You transcribe screenshots of social media posts and maps so a travel app can look for places in the text. ' +
  'Return ONLY a JSON object, no prose, no markdown fences.';

// The model only copies text. Asking it to also decide whether the text names a
// place made it return nothing for a plain "📍 BAR BASSO, Milano"; that decision
// belongs to the place extractor.
const USER =
  'Transcribe this screenshot. Return {"app": "instagram" | "tiktok" | "pinterest" | "other", ' +
  '"author": the poster\'s handle without "@" or null, ' +
  '"text": all the text in the post, one line per block: the location tag, the caption with its hashtags, ' +
  'text written on the photo or video, stickers, titles, addresses, and visible comments}. ' +
  'Copy names exactly as written. Leave out only the clock and status bar, like and follower counts, buttons and app menus. ' +
  'Return an empty "text" only when the image has no other text at all.';

/**
 * Parse the model's JSON. Returns null when it isn't a usable object.
 * Exported for unit testing.
 */
export function parseScreenshotReading(raw: string): ScreenshotReading | null {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try {
    const parsed: unknown = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const rec = parsed as Record<string, unknown>;
    const app: ScreenshotApp =
      rec.app === 'instagram' || rec.app === 'tiktok' || rec.app === 'pinterest' ? rec.app : 'other';
    const author =
      typeof rec.author === 'string' && rec.author.trim()
        ? rec.author.trim().replace(/^@+/, '').slice(0, 60)
        : undefined;
    const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, 4000) : '';
    return { app, author, text };
  } catch {
    logger.warn({ sample: cleaned.slice(0, 200) }, 'SCREENSHOT: JSON parse failed');
    return null;
  }
}

/** Ask a vision model what the screenshot says. Throws on API failure or an unusable reply. */
export async function readScreenshot(dataUrl: string): Promise<ScreenshotReading> {
  const model =
    process.env.OPENAI_VISION_MODEL || openaiModel();
  const response = await openai().chat.completions.create({
    model,
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: [
          { type: 'text', text: USER },
          { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } },
        ],
      },
    ],
    response_format: { type: 'json_object' },
    max_completion_tokens: 2000,
    reasoning_effort: 'none',
  });
  const raw = response.choices[0]?.message?.content?.trim() ?? '';
  const reading = parseScreenshotReading(raw);
  // Not "no places found": the person should be told to try again.
  if (!reading) throw new Error('Screenshot reply was not usable JSON');
  return reading;
}

const HANDLE_RE = /^[A-Za-z0-9._]{1,30}$/;

/**
 * Credit link for a screenshot: the poster's profile, when the app and handle
 * are known. Screenshots have no post URL. Exported for unit testing.
 */
export function profileUrl(app: ScreenshotApp, author?: string): string {
  if (!author || !HANDLE_RE.test(author)) return '';
  if (app === 'instagram') return `https://www.instagram.com/${author}/`;
  if (app === 'tiktok') return `https://www.tiktok.com/@${author}`;
  if (app === 'pinterest') return `https://www.pinterest.com/${author}/`;
  return '';
}
