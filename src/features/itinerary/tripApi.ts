import { supabase, getAuthUser } from '../../lib/supabaseClient';
import type { Json } from '../../lib/database.types';
import { readPlan, type TripPlan } from '../../../api/lib/tripPlan';
import { planMarkdown } from '../../../api/lib/tripPlanText';
import type { ItineraryInput } from './types';
import { getOfflineTrip, keepOffline, type OfflineTrip } from './offlineTrips';

/** One trip as the trip page shows it. */
export type Trip = Omit<OfflineTrip, 'savedAt'> & {
  travel_pace: string | null;
  budget: string | null;
  interests: string[] | null;
  trip_type: string | null;
};

const TRIP_COLUMNS =
  'id, user_id, title, markdown_content, trip_plan, arrival_location, departure_location, start_date, end_date, is_public, travel_pace, budget, interests, trip_type';

export type TripLoad =
  | { status: 'ready'; trip: Trip; offline: boolean }
  | { status: 'missing' }
  | { status: 'error' };

/** The database holds whatever its owner stored, so the plan is checked on the way in. */
const toTrip = (row: object): Trip => ({ ...(row as Trip), trip_plan: readPlan((row as { trip_plan?: unknown }).trip_plan) });

function fromOffline(copy: OfflineTrip): Trip {
  return { ...copy, travel_pace: null, budget: null, interests: null, trip_type: null };
}

/**
 * Load a trip (RLS: your own, or a public one). Every loaded trip is kept as
 * an offline copy; when the network fails, that copy is shown instead.
 */
export async function loadTrip(id: string): Promise<TripLoad> {
  try {
    const { data, error } = await supabase.from('itineraries').select(TRIP_COLUMNS).eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) return { status: 'missing' };
    const trip = toTrip(data);
    keepOffline([trip]);
    return { status: 'ready', trip, offline: false };
  } catch {
    const copy = getOfflineTrip(id);
    return copy ? { status: 'ready', trip: fromOffline(copy), offline: true } : { status: 'error' };
  }
}

/** Store a changed plan of your own trip. The text always says the same as the plan. */
export async function saveTripPlan(id: string, plan: TripPlan): Promise<void> {
  const { data, error } = await supabase
    .from('itineraries')
    .update({ trip_plan: plan as unknown as Json, markdown_content: planMarkdown(plan) })
    .eq('id', id)
    .select('id')
    .maybeSingle();
  if (error) throw error;
  // Without a match, the database changes nothing and reports no error.
  if (!data) throw new Error('This trip could not be saved.');
}

export async function renameTrip(id: string, title: string): Promise<void> {
  const { data, error } = await supabase.from('itineraries').update({ title }).eq('id', id).select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('This trip could not be renamed.');
}

/** What a saved trip was planned from, as far as we still know it. */
export function tripInput(trip: Trip, plan: TripPlan): ItineraryInput {
  const town = (place: string) => place.split(',')[0].trim().toLowerCase();
  const nights = plan.route
    ? plan.route.stops.map((s) => [s.town, s.country].filter(Boolean).join(', '))
    : plan.days.flatMap((d) => (d.sleepIn ? [d.sleepIn] : []));
  const start = trip.arrival_location || nights[0] || trip.title;
  const end = trip.departure_location || nights[nights.length - 1] || start;
  return {
    arrival: { location: start, date: plan.days[0].date },
    departure: { location: end, date: plan.days[plan.days.length - 1].date },
    stops: [...new Set(nights)].filter((n) => ![town(start), town(end)].includes(town(n))),
    travelPace: (trip.travel_pace ?? undefined) as ItineraryInput['travelPace'],
    budget: (trip.budget ?? undefined) as ItineraryInput['budget'],
    interests: trip.interests ?? undefined,
    tripType: (trip.trip_type ?? undefined) as ItineraryInput['tripType'],
  };
}

/** Copy someone's public trip into your own trips (private). Returns the new id. */
export async function copyTrip(trip: Trip): Promise<string> {
  const { data: userData } = await getAuthUser();
  const userId = userData.user?.id;
  if (!userId) throw new Error('Sign in to save a copy.');
  const { data, error } = await supabase
    .from('itineraries')
    .insert({
      user_id: userId,
      title: trip.title,
      markdown_content: trip.markdown_content,
      trip_plan: trip.trip_plan as unknown as Json,
      arrival_location: trip.arrival_location,
      departure_location: trip.departure_location,
      start_date: trip.start_date,
      end_date: trip.end_date,
      travel_pace: trip.travel_pace,
      budget: trip.budget,
      interests: trip.interests,
      trip_type: trip.trip_type,
      is_public: false,
    })
    .select(TRIP_COLUMNS)
    .single();
  if (error) throw error;
  keepOffline([toTrip(data)]);
  return data.id;
}
