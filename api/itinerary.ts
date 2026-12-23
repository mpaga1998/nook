import { planEvents, TRIP_EVENTS_TYPE, type TripEvent } from './lib/tripPlan.js';
import { VercelRequest, VercelResponse } from '@vercel/node';
import { TripInput, ItineraryResponse } from './lib/types.js';
import { generateItinerary, type Stretch } from './lib/openai.js';
import { generateSuggestions, type GenerationContext } from './lib/itineraryRefinement.js';
import { initSupabase } from './lib/supabaseServer.js';
import { requireAuth } from './lib/requireAuth.js';
import { validateBodySize } from './lib/validateBodySize.js';
import { enforceRateLimit, ITINERARY_RATE_LIMIT } from './lib/rateLimit.js';
import { claimTrip, getAllowance, noTripsLeft, plannerForRewrite, returnTrip, type Claim } from './lib/plannerAllowance.js';
import { buildTravelContext } from './lib/travelContext.js';
import { fetchPlacesContext } from './lib/placesContext.js';
import { fetchCommunityPins } from './lib/communityPins.js';
import { fetchWeatherContext } from './lib/weatherContext.js';
import { buildPracticalContext } from './lib/practicalContext.js';
import { buildBudgetContext } from './lib/budgetContext.js';
import { moderateText, MODERATION_REJECTION_MESSAGE } from './lib/moderation.js';
import { captureApiError } from './lib/sentryServer.js';
import { applyCors } from './lib/cors.js';
import { createLogger, logger } from './lib/log.js';
import { buildTripKey, getCachedItinerary, setCachedItinerary } from './lib/itineraryCache.js';
import { parseRegenerateDay } from './lib/regenerateDay.js';
import { findSavedRoute, findSavedTrip, readTripId, saveTrip, storeDays } from './lib/savedTrips.js';
import { placesAt, stopDays } from './lib/tripRoute.js';
import { calculateNights } from './lib/inputValidation.js';

// Load environment variables

/**
 * Look up the authenticated user's first name from the profiles table.
 * Best-effort: returns undefined on any failure (RLS, missing row, DB down).
 * Used for prompt personalization only — never for authorization.
 */
async function fetchFirstName(userId: string): Promise<string | undefined> {
  try {
    const supabase = initSupabase();
    const { data, error } = await supabase
      .from('profiles')
      .select('first_name')
      .eq('id', userId)
      .single();
    if (error) {
      logger.warn({ err: error.message }, 'ITINERARY: profile lookup failed');
      return undefined;
    }
    return data?.first_name || undefined;
  } catch (e) {
    logger.warn({ err: e instanceof Error ? e.message : e }, 'ITINERARY: profile lookup threw');
    return undefined;
  }
}

/** An empty line this often keeps the connection from looking idle while the planner thinks. */
const KEEP_ALIVE_MS = 10_000;

const eventLine = (event: TripEvent) => `${JSON.stringify(event)}\n`;

/** "Plan these days": one stop of a saved route. Everything else comes from the trip itself. */
async function readStopRequest(userId: string, raw: unknown) {
  const { tripId, stop } = (typeof raw === 'object' && raw !== null ? raw : {}) as { tripId?: unknown; stop?: unknown };
  const id = readTripId(tripId);
  const saved = id && await findSavedRoute(userId, id);
  const stops = (saved && saved.plan.route?.stops) || [];
  if (!id || !saved || typeof stop !== 'number' || !stops[stop]) return null;
  const { from, to } = stopDays(stops, stop);
  const stretch: Stretch = {
    from, to, town: stops[stop].town, startsIn: stops[stop - 1]?.town, picks: placesAt(stops[stop]),
    otherPlaces: stops.filter((_, i) => i !== stop).flatMap(placesAt),
  };
  return { id, plan: saved.plan, input: saved.input, stretch };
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

  // How many trips are left, and which planner writes the next one.
  if (req.method === 'GET') {
    const reader = await requireAuth(req, res);
    if (!reader) return;
    const allowance = await getAllowance(reader.id);
    res.setHeader('Cache-Control', 'no-store');
    if (allowance) res.status(200).json(allowance);
    else res.status(503).json({ error: 'Your trips could not be counted.' });
    return;
  }

  if (req.method !== 'POST') {
    const response: ItineraryResponse = {
      success: false,
      itinerary: '',
      error: 'Method not allowed',
    };
    res.status(405).json(response);
    return;
  }

  // 🔐 Verify JWT. On failure, requireAuth already wrote the 401 — we just bail.
  const user = await requireAuth(req, res);
  if (!user) return;

  // 📦 Reject oversized payloads before doing any real work. 413 on too big.
  if (!validateBodySize(req, res)) return;

  // 🚦 Per-user rate limit (protects OpenAI bill). 429 on breach.
  if (!(await enforceRateLimit(user.id, res, ITINERARY_RATE_LIMIT))) return;

  let claim: Claim | undefined;
  try {
    const routeStartTime = Date.now();

    // Whitelist ONLY trip-related body fields. Any userId / userFirstName the client
    // sends is ignored — those come from the verified JWT + the profiles table.
    const body = (req.body ?? {}) as Partial<TripInput>;
    const accept = req.headers.accept ?? '';
    // The app asks for the trip as data. An app opened before that existed
    // still asks for text.
    const wantsEvents = accept.includes(TRIP_EVENTS_TYPE);
    const planStop = (req.body as { planStop?: unknown } | undefined)?.planStop;
    const atStop = planStop === undefined ? undefined : wantsEvents ? await readStopRequest(user.id, planStop) : null;
    if (atStop === null) {
      res.status(404).json({ success: false, itinerary: '', error: 'This stop could not be found in your trips.' } satisfies ItineraryResponse);
      return;
    }
    const tripInput: TripInput = atStop?.input ?? {
      arrival: body.arrival!,
      departure: body.departure!,
      stops: body.stops,
      desiredAttractions: body.desiredAttractions,
      travelPace: body.travelPace,
      interests: body.interests,
      budget: body.budget,
      notes: body.notes,
      tripType: body.tripType,
      ...(body.shape === 'route' && wantsEvents && { shape: 'route' as const }),
    };

    log.info({ userId: user.id, regenerateDay: (req.body as { regenerateDay?: { day?: unknown } })?.regenerateDay?.day, arrival: tripInput.arrival?.location, departure: tripInput.departure?.location, stops: tripInput.stops, pace: tripInput.travelPace, budget: tripInput.budget, tripType: tripInput.tripType ?? 'unspecified' }, 'ITINERARY: Request received');

    // Validation
    if (!tripInput.arrival?.date || !tripInput.departure?.date) {
      const response: ItineraryResponse = {
        success: false,
        itinerary: '',
        error: 'Arrival and departure dates are required',
      };
      res.status(400).json(response);
      return;
    }

    // 🔁 "Regenerate this day": same trip input plus the day to rewrite.
    const regenerate = parseRegenerateDay(
      (req.body as { regenerateDay?: unknown } | undefined)?.regenerateDay,
      Math.max(1, calculateNights(tripInput) + 1),
    );
    if (regenerate && 'error' in regenerate) {
      const response: ItineraryResponse = { success: false, itinerary: '', error: regenerate.error };
      res.status(400).json(response);
      return;
    }
    const regenerateDay = regenerate ?? undefined;

    // ⚡ Itinerary cache check — if the same user submitted this exact trip
    // within the last 24 hours, serve the cached result and skip all I/O.
    const tripKey = buildTripKey(tripInput);
    // A day rewrite must give a new answer each time, so it skips the cache.
    // An app that sends an id wants the trip saved under it.
    const tripId = wantsEvents && !regenerateDay && !atStop ? readTripId((req.body as { tripId?: unknown } | undefined)?.tripId) : undefined;
    if (atStop) {
      // Planned before, or by a request whose connection dropped.
      const days = atStop.plan.days.slice(atStop.stretch.from - 1, atStop.stretch.to);
      if (days.every((d) => d.items.length > 0)) {
        res.setHeader('Content-Type', `${TRIP_EVENTS_TYPE}; charset=utf-8`);
        res.status(200);
        res.write([...days.map((day): TripEvent => ({ type: 'day', day })), { type: 'end' as const }].map(eventLine).join(''));
        res.end();
        return;
      }
    }
    const cached = regenerateDay || atStop ? null : await getCachedItinerary(user.id, tripKey);
    // Someone who became a member since gets the trip from the Premium Planner.
    const outdated = cached?.plan && cached.plan.planner !== 'premium' && (await getAllowance(user.id))?.member;
    if (cached && !outdated && (cached.plan || !wantsEvents)) {
      log.info({ tripKey: tripKey.slice(0, 8) }, 'ITINERARY: Serving from cache');
      let { plan } = cached;
      let saved: TripEvent[] = [];
      if (tripId && plan) {
        // The same trip again: the saved one, with any changes made since. A deleted one is saved anew.
        const kept = cached.savedAs ? await findSavedTrip(user.id, cached.savedAs) : null;
        const now = kept ?? await saveTrip(user.id, tripId, tripInput, plan);
        if (kept) plan = kept.plan;
        else if (now) await setCachedItinerary(user.id, tripKey, { markdown: cached.markdown, plan }, now.id);
        if (now) saved = [{ type: 'saved', id: now.id, title: now.title }];
      }
      res.setHeader('X-Itinerary-Cache', 'hit');
      if (wantsEvents || accept.includes('text/plain')) {
        res.setHeader('Content-Type', `${wantsEvents ? TRIP_EVENTS_TYPE : 'text/plain'}; charset=utf-8`);
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.status(200);
        res.write(wantsEvents && plan ? [...saved, ...planEvents(plan)].map(eventLine).join('') : cached.markdown);
        res.end();
      } else {
        res.status(200).json({ success: true, itinerary: cached.markdown });
      }
      return;
    }

    // 🛡️ 4.4: Moderate user-supplied free-text fields BEFORE we spend money on
    // Mapbox / weather / OpenAI. Locations are not moderated — they're
    // geographic strings, false-positive rate would be too high (war-zone
    // place names trip violence categories). We moderate notes +
    // desiredAttractions joined into one input. Fails open inside moderateText
    // — see api/lib/moderation.ts.
    const userText = [
      tripInput.notes,
      ...(tripInput.desiredAttractions ?? []),
      regenerateDay?.request,
    ]
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .join('\n');
    if (userText) {
      const moderation = await moderateText(userText);
      if (moderation.flagged) {
        log.warn({ userId: user.id, categories: moderation.categories }, 'ITINERARY: Request rejected by moderation');
        const response: ItineraryResponse = {
          success: false,
          itinerary: '',
          error: MODERATION_REJECTION_MESSAGE,
        };
        res.status(400).json(response);
        return;
      }
    }

    // 🎟️ Count the trip, now that nothing about the request itself can stop it.
    // Rewriting a day isn't a new trip, and neither is a stop of one.
    if (!regenerateDay && !atStop) {
      claim = await claimTrip(user.id);
      if (!claim.planner) {
        log.info({ userId: user.id }, 'ITINERARY: No trips left this month');
        res.status(429).json({ success: false, itinerary: '', error: noTripsLeft() } satisfies ItineraryResponse);
        return;
      }
    }
    const planner = claim?.planner ?? await plannerForRewrite(user.id, atStop?.plan.planner ?? regenerateDay?.planner);
    log.info({ userId: user.id, planner }, 'ITINERARY: Planner chosen');

    // Kick off the profile lookup immediately so it runs in parallel with
    // any remaining pre-flight work. We only await it right before the
    // generator call actually needs firstName.
    const firstNamePromise = fetchFirstName(user.id);

    // Build the destination context (country / currency / units / holidays /
    // religious periods / transport hints) synchronously — it's just lookups,
    // no I/O. Pass all locations so multi-country trips get per-country hints.
    const allLocations = [
      tripInput.arrival.location,
      ...(tripInput.stops ?? []),
      tripInput.departure.location,
    ];
    const travelContext = buildTravelContext(
      tripInput.arrival.location,
      tripInput.arrival.date,
      tripInput.departure.date,
      allLocations
    );
    log.info({ country: travelContext.countryName, currency: travelContext.currency, holidays: travelContext.holidays.length }, 'ITINERARY: Travel context built');

    // B1 + B2: Fetch real nearby places; share geocoded coords with community pins
    // to avoid a second round of Mapbox geocoding. Both are best-effort —
    // failures silently return empty contexts so generation always proceeds.
    const placesContext = await fetchPlacesContext(
      tripInput.arrival.location,
      tripInput.departure.location,
      tripInput.stops
    );
    const communityPinsContext = await fetchCommunityPins(
      placesContext.geocodedCoords,
      tripInput.interests
    );
    log.info({ locations: placesContext.byLocation.map((l) => l.location.split(',')[0]), communityPins: communityPinsContext.pins.length }, 'ITINERARY: Places + community pins fetched');

    // C1: Weather — runs in parallel with community-pins fetch above; reuses
    // geocoded coords from B1 so no extra Mapbox calls are needed. Best-effort.
    const arrivalCoords = placesContext.geocodedCoords.get(tripInput.arrival.location);
    const weatherContext = arrivalCoords
      ? await fetchWeatherContext(
          tripInput.arrival.location,
          arrivalCoords.lat,
          arrivalCoords.lng,
          tripInput.arrival.date
        )
      : undefined;

    // C2 + C3: Synchronous static lookups — zero I/O, no latency impact.
    const practicalContext = buildPracticalContext(
      travelContext.countryIso2,
      travelContext.countryName
    );
    const budgetContext = buildBudgetContext(
      travelContext.countryIso2,
      travelContext.countryName,
      tripInput.budget as 'budget' | 'mid-range' | 'luxury' | undefined,
      travelContext.currency
    );
    log.info({ hasPractical: !!practicalContext, hasBudget: !!budgetContext, costBand: budgetContext?.costBand }, 'ITINERARY: Practical + budget context ready');

    // If the client asked for streaming (default for our UI), push each day as
    // soon as it is finished. Otherwise fall back to the old JSON-blob response for any
    // legacy caller. The client opts in via Accept: text/plain, which our
    // itineraryApi.ts sets.
    const wantsStream = wantsEvents || accept.includes('text/plain');

    if (wantsStream) {
      // Chunked transfer encoding. We ignore the shape of ItineraryResponse
      // here — the client reads the pieces off a ReadableStream.
      res.setHeader('Content-Type', `${wantsEvents ? TRIP_EVENTS_TYPE : 'text/plain'}; charset=utf-8`);
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
      res.status(200);
      // Flush headers so the client sees the 200 before the first token.
      // VercelResponse doesn't surface flushHeaders in its type, but it
      // exists on the underlying Node ServerResponse — narrow safely.
      const flushable = res as VercelResponse & { flushHeaders?: () => void };
      if (typeof flushable.flushHeaders === 'function') {
        flushable.flushHeaders();
      }

      const firstName = await firstNamePromise;
      log.info('ITINERARY: Starting stream');

      const keepAlive = wantsEvents ? setInterval(() => res.write('\n'), KEEP_ALIVE_MS) : undefined;
      const result = await generateItinerary(tripInput, {
        firstName,
        travelContext,
        placesContext,
        communityPinsContext,
        weatherContext,
        practicalContext,
        budgetContext,
        regenerateDay,
        stretch: atStop?.stretch,
        planner,
        ...(wantsEvents ? { onEvent: (e: TripEvent) => res.write(eventLine(e)) } : { onToken: (text: string) => res.write(text) }),
      }).finally(() => clearInterval(keepAlive));

      // Everything is stored before the answer ends: afterwards the function is
      // paused, and a write that is still on its way gets lost. This also runs
      // when the traveler's connection is gone.
      const saved = tripId ? await saveTrip(user.id, tripId, tripInput, result.plan) : null;
      // A rewritten day, or a trip with a day missing, is not a whole itinerary.
      if (!regenerateDay && !atStop && result.failedDays.length === 0) await setCachedItinerary(user.id, tripKey, result, saved?.id);
      if (atStop) await storeDays(user.id, atStop.id, result.plan.days);
      if (saved) res.write(eventLine({ type: 'saved', ...saved }));
      if (wantsEvents) res.write(eventLine({ type: 'end' }));

      const generationTime = Date.now() - routeStartTime;
      log.info({ durationMs: generationTime }, 'ITINERARY: Stream complete');
      res.end();
      return;
    }

    // Legacy JSON path — buffer the full result, return one response.
    const firstName = await firstNamePromise;
    log.info('ITINERARY: Starting non-stream generation');
    const result = await generateItinerary(tripInput, { firstName, travelContext, placesContext, communityPinsContext, weatherContext, practicalContext, budgetContext, regenerateDay, planner });
    const generationTime = Date.now() - routeStartTime;
    log.info({ durationMs: generationTime }, 'ITINERARY: Non-stream generation complete');
    if (!regenerateDay && result.failedDays.length === 0) await setCachedItinerary(user.id, tripKey, result);

    const response: ItineraryResponse = {
      success: true,
      itinerary: result.markdown,
    };
    res.status(200).json(response);
  } catch (error) {
    log.error({ err: error instanceof Error ? error.message : error }, 'ITINERARY: Generation error');
    captureApiError(error, { userId: user.id });
    if (claim) await returnTrip(claim);

    let statusCode = 500;
    let errorMessage = 'Failed to generate itinerary';
    let suggestions: string[] = [];

    if (error instanceof Error) {
      if (error.message.includes('validation')) {
        statusCode = 400;
        errorMessage = error.message;

        // Generate helpful suggestions based on error context. Validation
        // errors thrown deeper in the pipeline tack a `context` field onto
        // the Error instance — type the cast against the actual shape so
        // generateSuggestions accepts it without an `any` round-trip.
        const context = (error as Error & { context?: GenerationContext }).context;
        if (context && req.body) {
          suggestions = generateSuggestions(req.body as TripInput, context);
        }
      } else {
        errorMessage = error.message;
      }
    }

    // If we've already started streaming the body, we can't send a JSON
    // error response — headers are committed. Best we can do is append an
    // error marker the client will pick up and close the stream.
    if (res.headersSent) {
      try {
        res.write((req.headers.accept ?? '').includes(TRIP_EVENTS_TYPE)
          ? eventLine({ type: 'error', message: errorMessage })
          : `\n\n__ITINERARY_ERROR__:${errorMessage}`);
      } catch {
        /* socket might already be gone */
      }
      res.end();
      return;
    }

    const response: ItineraryResponse = {
      success: false,
      itinerary: '',
      error: errorMessage,
      ...(suggestions.length > 0 && { suggestions }),
    };
    res.status(statusCode).json(response);
  }
}
