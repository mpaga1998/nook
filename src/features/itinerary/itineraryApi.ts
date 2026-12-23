import type { ItineraryInput, TripType } from './types';
import { TRIP_EVENTS_TYPE, type TripDay, type TripEvent, type Planner, type TripPlan } from '../../../api/lib/tripPlan';
import { placesOf, type SwapOptions, type SwapRequest } from '../../../api/lib/tripEdit';
import { townOn } from '../../../api/lib/tripRoute';
import type { PlannerAllowance } from '../../../api/lib/plannerAllowance';
import { supabase } from '../../lib/supabaseClient';

// Single deploy target is Vercel - frontend always talks to /api, relative.
// VITE_API_BASE_URL can override for staging/preview setups that point elsewhere.
const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

/**
 * Pull the current Supabase JWT for the signed-in user.
 * Throws if the user is not signed in - callers should surface that to the UI.
 */
async function getAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    console.error('Failed to read Supabase session:', error.message);
    throw new Error('Could not read your session. Please sign in again.');
  }
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('You need to be signed in to do that.');
  }
  return token;
}

/** Ask the planner to rewrite one day of an existing itinerary. */
export interface RegenerateDayBody {
  day: number;
  /** The day as text, to write a different one. */
  current?: string;
  /** Or the day as the traveler changed it, to repair it and keep what they picked. */
  fix?: TripDay;
  keep?: string[];
  otherPlaces: string[];
  /** Where the days around this one leave and expect the traveler. */
  startsIn?: string;
  endsIn?: string;
  request?: string;
  /** The planner that wrote the trip, so that the new day comes from the same one. */
  planner?: Planner;
}

/** Sends a question to the planner, and hands on each piece of its answer. */
async function askPlanner(body: object, onEvent: (event: TripEvent) => void): Promise<void> {
  const token = await getAccessToken();
  const response = await fetch(`${API_BASE}/itinerary`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: TRIP_EVENTS_TYPE,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new Error('Could not reach nook. Check your connection. If your trip had started, it will be in your trips in a few minutes.');
  });

  if (!response.ok || !response.body) {
    // Rejected before streaming started: a JSON error.
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || error.error || `Failed to generate itinerary: ${response.statusText}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  let ended = false;
  const take = (line: string) => {
    if (!line.trim()) return;
    const event = JSON.parse(line) as TripEvent;
    if (event.type === 'error') throw new Error(event.message || 'Itinerary generation failed');
    if (event.type === 'end') ended = true;
    else onEvent(event);
  };
  while (true) {
    const { value, done } = await reader.read().catch(() => { throw new ConnectionLost(); });
    if (done) break;
    const lines = (rest + decoder.decode(value, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    lines.forEach(take);
  }
  if (!ended) throw new ConnectionLost();
}

/** How many trips you can still plan, and which planner writes the next one. */
export async function fetchAllowance(): Promise<PlannerAllowance> {
  const token = await getAccessToken();
  const response = await fetch(`${API_BASE}/itinerary`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error('Your trips could not be counted.');
  return (await response.json()) as PlannerAllowance;
}

/** The planner had started, and may still be writing the trip. */
export class ConnectionLost extends Error {
  constructor() { super('The connection dropped before the trip was finished. Try again.'); }
}

/**
 * Plan a trip, or rewrite one of its days. `onEvent` gets each piece as it
 * arrives, one finished day at a time. Rejects when the planner reports an
 * error, and with ConnectionLost when the connection ends before the trip is
 * complete. The server saves a whole trip under `tripId`, connection or not.
 */
export async function planTrip(
  input: ItineraryInput,
  onEvent: (event: TripEvent) => void,
  regenerateDay?: RegenerateDayBody,
  tripId?: string,
): Promise<void> {
  await askPlanner(regenerateDay ? { ...input, regenerateDay } : { ...input, tripId }, onEvent);
}

/**
 * Plan one stop of your own saved route day by day. The server also puts the
 * days in the saved trip, connection or not.
 */
export async function planStopDays(tripId: string, stop: number): Promise<TripDay[]> {
  const days: TripDay[] = [];
  await askPlanner({ planStop: { tripId, stop } }, (event) => { if (event.type === 'day') days.push(event.day); });
  return days;
}

/** Ask the planner to make a changed day work again. */
export async function repairDay(input: ItineraryInput, plan: TripPlan, day: TripDay, keep: string[]): Promise<TripDay> {
  let repaired: TripDay | undefined;
  await planTrip(input, (event) => { if (event.type === 'day' && event.day.day === day.day) repaired = event.day; }, {
    day: day.day, fix: day, keep, otherPlaces: placesOf(plan, day.day),
    startsIn: plan.days[day.day - 2]?.sleepIn ?? townOn(plan.route?.stops ?? [], day.day - 1), endsIn: day.sleepIn, planner: plan.planner,
  });
  if (!repaired || repaired.items.length === 0) throw new Error('Could not fix this day. Try again.');
  return repaired;
}

/** Other places for one moment of a day. */
export async function findSwaps(request: SwapRequest, signal?: AbortSignal): Promise<SwapOptions> {
  const token = await getAccessToken();
  const response = await fetch(`${API_BASE}/itinerary/swap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(request),
    signal,
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.message || answer.error || 'Could not find other places. Try again.');
  return answer as SwapOptions;
}

export async function saveItineraryToProfile(
  _userId: string, // deprecated - kept to avoid breaking callers; server uses JWT
  title: string,
  plan: TripPlan,
  params: {
    arrivalLocation: string;
    departureLocation: string;
    startDate: string;
    endDate: string;
    travelPace?: string;
    budget?: string;
    interests?: string[];
    tripType?: TripType;
  }
): Promise<{ success: boolean; itineraryId: string; message: string }> {
  console.log('Saving itinerary to profile:', { title });

  try {
    const token = await getAccessToken();

    // NB: userId intentionally NOT sent - server uses the verified JWT as the
    // only source of truth for ownership.
    const payload = {
      title,
      plan,
      arrivalLocation: params.arrivalLocation,
      departureLocation: params.departureLocation,
      startDate: params.startDate,
      endDate: params.endDate,
      travelPace: params.travelPace,
      budget: params.budget,
      interests: params.interests || [],
      tripType: params.tripType,
    };

    console.log('Fetching from:', `${API_BASE}/itinerary/save`);

    const response = await fetch(`${API_BASE}/itinerary/save`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });

    console.log('Save response status:', response.status);

    const responseData = await response.json();
    console.log('Save response data:', responseData);

    if (!response.ok) {
      console.error('Save API error:', responseData);
      throw new Error(responseData.error || `Failed to save itinerary: ${response.statusText}`);
    }

    if (!responseData.success) {
      console.error('Save failed:', responseData.error);
      throw new Error(responseData.error || 'Unknown error');
    }

    console.log('Itinerary saved:', responseData.itineraryId);
    return responseData;
  } catch (err) {
    console.error('Save fetch error:', err);
    if (err instanceof Error) {
      throw err;
    }
    throw new Error('Failed to save itinerary');
  }
}
