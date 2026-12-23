/**
 * Trips are saved as soon as they are written, by the server, so that a lost
 * connection doesn't lose the trip. The app picks the id before it asks, and
 * can find the trip under it afterwards.
 */

import type { Json } from '../../src/lib/database.types.js';
import { logger } from './log.js';
import { initSupabase } from './supabaseServer.js';
import { cleanText, fillDays, readPlan, type TripDay, type TripPlan } from './tripPlan.js';
import { planMarkdown } from './tripPlanText.js';
import type { TripInput, TripType } from './types.js';

export interface SavedTrip {
  id: string;
  title: string;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** The id the app picked, or undefined for an app that saves trips itself. */
export const readTripId = (raw: unknown): string | undefined => (typeof raw === 'string' && UUID.test(raw) ? raw.toLowerCase() : undefined);

const ALREADY_THERE = '23505';

/** Null when it couldn't be saved. The app then offers to save it by hand. */
export async function saveTrip(userId: string, id: string, input: TripInput, plan: TripPlan): Promise<SavedTrip | null> {
  const title = cleanText(plan.title, 80) || cleanText(input.arrival.location, 80);
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const { error } = await initSupabase().from('itineraries').insert({
        id,
        user_id: userId,
        title,
        markdown_content: planMarkdown(plan),
        trip_plan: plan as unknown as Json,
        arrival_location: input.arrival.location,
        departure_location: input.departure.location,
        start_date: input.arrival.date,
        end_date: input.departure.date,
        travel_pace: input.travelPace,
        budget: input.budget,
        interests: input.interests ?? [],
        trip_type: input.tripType ?? null,
      });
      // On the second attempt: the first one did arrive, only its answer didn't.
      if (!error || (attempt === 2 && error.code === ALREADY_THERE && await findSavedTrip(userId, id))) return { id, title };
      logger.warn({ attempt, code: error.code, err: error.message }, 'SAVED_TRIPS: Trip could not be saved');
    } catch (e) {
      logger.warn({ attempt, err: e instanceof Error ? e.message : e }, 'SAVED_TRIPS: Trip could not be saved');
    }
  }
  return null;
}

/** Someone's own saved trip as it is now, or null when it is gone. */
export async function findSavedTrip(userId: string, id: string): Promise<(SavedTrip & { plan: TripPlan }) | null> {
  try {
    const { data, error } = await initSupabase().from('itineraries').select('id, title, trip_plan').eq('id', id).eq('user_id', userId).maybeSingle();
    if (error) throw new Error(error.message);
    const plan = readPlan(data?.trip_plan);
    return data && plan ? { id: data.id, title: data.title, plan } : null;
  } catch (e) {
    logger.warn({ err: e instanceof Error ? e.message : e }, 'SAVED_TRIPS: Trip could not be read');
    return null;
  }
}

const COLUMNS = 'title, trip_plan, arrival_location, departure_location, start_date, end_date, travel_pace, budget, interests, trip_type';

/** Someone's own saved route, with what it was planned from. */
export async function findSavedRoute(userId: string, id: string): Promise<{ title: string; plan: TripPlan; input: TripInput } | null> {
  const { data, error } = await initSupabase().from('itineraries').select(COLUMNS).eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error('Your trip could not be read. Try again.');
  const plan = readPlan(data?.trip_plan);
  if (!data || !plan?.route) return null;
  const { stops } = plan.route;
  const named = (s: (typeof stops)[number]) => [s.town, s.country].filter(Boolean).join(', ');
  return {
    title: data.title,
    plan,
    input: {
      arrival: { date: plan.days[0].date, location: data.arrival_location || named(stops[0]) },
      departure: { date: plan.days[plan.days.length - 1].date, location: data.departure_location || named(stops[stops.length - 1]) },
      stops: stops.map(named),
      travelPace: (data.travel_pace ?? undefined) as TripInput['travelPace'],
      budget: (data.budget ?? undefined) as TripInput['budget'],
      interests: data.interests ?? undefined,
      tripType: (data.trip_type ?? undefined) as TripType | undefined,
    },
  };
}

/** Puts new days in a saved trip, next to anything the traveler changed in the meantime. */
export async function storeDays(userId: string, id: string, days: TripDay[]): Promise<boolean> {
  try {
    const now = await findSavedTrip(userId, id);
    if (!now) return false;
    const plan = fillDays(now.plan, days);
    const { error } = await initSupabase().from('itineraries')
      .update({ trip_plan: plan as unknown as Json, markdown_content: planMarkdown(plan) })
      .eq('id', id).eq('user_id', userId);
    if (error) throw new Error(error.message);
    return true;
  } catch (e) {
    logger.warn({ err: e instanceof Error ? e.message : e }, 'SAVED_TRIPS: Days could not be stored');
    return false;
  }
}
