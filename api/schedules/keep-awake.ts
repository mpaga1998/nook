import { handleSchedule } from '@vercel/schedules';
import { initSupabase } from '../lib/supabaseServer.js';
import { captureApiError, flushApiErrors } from '../lib/sentryServer.js';
import { logger } from '../lib/log.js';

/**
 * Keeps the free-plan Supabase project from being paused for inactivity.
 *
 * Supabase pauses free projects with low database activity over 7 days and says
 * "a few user requests to the database each day" is typically enough. The
 * `keep-database-awake` schedule in vercel.json runs this every 6 hours, and
 * each run makes a few small reads. Not needed once the project is on a paid plan.
 *
 * Private function: only Vercel's scheduler can call it, so there is no secret.
 * A failed run is reported to Sentry, because it usually means the database is
 * paused or unreachable.
 */

const TABLES = ['pins', 'profiles', 'itineraries'] as const;

export const POST = handleSchedule(async () => {
  try {
    const supabase = initSupabase();
    const results = await Promise.all(TABLES.map((table) => supabase.from(table).select('id').limit(1)));
    for (const [i, { error }] of results.entries()) {
      if (error) throw new Error(`Database check-in failed on ${TABLES[i]}: ${error.message}`);
    }
    logger.info({ reads: results.length }, 'KEEP-AWAKE: database answered');
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : err }, 'KEEP-AWAKE: failed');
    captureApiError(err, { schedule: 'keep-database-awake' });
    await flushApiErrors();
    throw err; // marks the run as failed in Vercel's schedule history
  }
});
