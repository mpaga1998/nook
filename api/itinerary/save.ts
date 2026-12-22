import { VercelRequest, VercelResponse } from '@vercel/node';
import { initSupabase } from '../lib/supabaseServer.js';
import { requireAuth } from '../lib/requireAuth.js';
import { validateBodySize } from '../lib/validateBodySize.js';
import { captureApiError } from '../lib/sentryServer.js';
import { applyCors } from '../lib/cors.js';
import { createLogger } from '../lib/log.js';
import type { Json } from '../../src/lib/database.types.js';
import { readPlan } from '../lib/tripPlan.js';
import { planMarkdown } from '../lib/tripPlanText.js';

// Load environment variables

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({
      success: false,
      error: 'Method not allowed',
    });
    return;
  }

  // 🔐 Verify JWT. On failure, requireAuth already wrote the 401.
  const user = await requireAuth(req, res);
  if (!user) return;

  // 📦 Reject oversized payloads (saved itineraries can be long — still cap at 100KB).
  if (!validateBodySize(req, res)) return;

  const log = createLogger(req);
  try {
    log.info({ userId: user.id }, 'SAVE: Route called');

    // NB: any `userId` in the body is ignored. The verified user from the JWT is
    // the only source of truth for ownership.
    const {
      title,
      markdown: sentMarkdown,
      plan: sentPlan,
      arrivalLocation,
      departureLocation,
      startDate,
      endDate,
      travelPace,
      budget,
      interests,
      tripType,
    } = req.body ?? {};

    // With a structured trip, the text is ours: it can't say anything else.
    // An app opened before trips had a structure sends only text.
    const plan = sentPlan === undefined ? null : readPlan(sentPlan);
    if (sentPlan !== undefined && !plan) {
      log.error('SAVE: Validation failed — unreadable plan');
      res.status(400).json({ success: false, error: 'This trip could not be read. Try planning it again.' });
      return;
    }
    const markdown = plan ? planMarkdown(plan) : sentMarkdown;

    log.info({ userId: user.id, hasTitle: !!title, hasPlan: !!plan, markdownLen: markdown?.length ?? 0, arrivalLocation, departureLocation, startDate, endDate }, 'SAVE: Received payload');

    // Validate required fields
    if (!title || !markdown) {
      log.error('SAVE: Validation failed — missing required fields');
      res.status(400).json({
        success: false,
        error: 'Missing required fields: title, markdown',
      });
      return;
    }

    let supabase;
    try {
      supabase = initSupabase();
    } catch (e) {
      log.error({ err: e }, 'SAVE: Supabase initialization failed');
      res.status(500).json({
        success: false,
        error: e instanceof Error ? e.message : 'Supabase not configured',
      });
      return;
    }

    log.info('SAVE: Validation passed, attempting insert');

    // Insert into itineraries table — user_id comes from verified JWT, not the body.
    const { data, error } = await supabase
      .from('itineraries')
      .insert({
        user_id: user.id,
        title,
        markdown_content: markdown,
        trip_plan: plan as unknown as Json,
        arrival_location: arrivalLocation,
        departure_location: departureLocation,
        start_date: startDate,
        end_date: endDate,
        travel_pace: travelPace,
        budget,
        interests: interests || [],
        trip_type: tripType ?? null,
      })
      .select('id')
      .single();

    if (error) {
      // Supabase returns PostgrestError-shaped objects from .insert(). Cast
      // to a narrow shape so we can pull the diagnostic fields without `any`.
      const dbErr = error as {
        message: string;
        code?: string;
        details?: string;
        hint?: string;
      };
      log.error({ message: dbErr.message, code: dbErr.code, details: dbErr.details, hint: dbErr.hint }, 'SAVE: Database error');
      res.status(400).json({
        success: false,
        error: `Database error: ${dbErr.message}`,
        details: dbErr.details,
      });
      return;
    }

    if (!data) {
      log.error('SAVE: No data returned after insert');
      res.status(400).json({
        success: false,
        error: 'Failed to save itinerary - no ID returned',
      });
      return;
    }

    log.info({ itineraryId: data.id, title, userId: user.id }, 'SAVE: Itinerary saved successfully');

    res.status(200).json({
      success: true,
      itineraryId: data.id,
      message: 'Itinerary saved successfully',
    });
  } catch (error) {
    captureApiError(error);
    log.error({ err: error instanceof Error ? error.message : String(error) }, 'SAVE: Unhandled error');

    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Internal server error',
    });
  }
}
