/**
 * A trip planned by stops: how long to stay where, how to get there, and what
 * is worth the time, without fixing it to days. The traveler can have one stop
 * planned day by day; those days live in the trip's `days`.
 */
import {
  amount, cleanNumber, cleanPin, cleanText, isObject, list, MAX_NAME, object, oneOf, oneOfThese, text, TRANSPORT_MODES,
  type Raw, type Schema,
} from './tripFields.js';
import type { TransportMode } from './tripPlan.js';

export type PickKind = 'museum' | 'landmark' | 'church' | 'nature' | 'beach' | 'market' | 'craft' | 'neighborhood' | 'nightlife' | 'activity' | 'event';

export interface RoutePick {
  name: string;
  /** Can be another town than the stop, for a day trip. */
  town: string;
  kind: PickKind;
  why: string;
  /** "Day trip", "November 2": only when it matters. */
  when?: string;
  minutes?: number;
  price?: number;
  pinId?: string;
}

export interface RouteFood {
  name: string;
  why: string;
  price?: number;
  pinId?: string;
}

export interface RouteRide {
  mode: TransportMode;
  from: string;
  to: string;
  minutes?: number;
}

export interface RouteStop {
  town: string;
  country: string;
  nights: number;
  /** For the list of stops. */
  short: string;
  /** Where to stay, and how to be there. */
  intro: string;
  /** The one thing that shapes the stay. */
  best?: { title: string; why: string };
  picks: RoutePick[];
  food: RouteFood[];
  /** The way here from the stop before, one item per ride. */
  rides: RouteRide[];
  rideNote?: string;
}

/** Something to arrange before leaving. */
export interface RouteTask {
  what: string;
  why: string;
  kind: 'bed' | 'ride' | 'ticket';
}

export interface TripRoute {
  stops: RouteStop[];
  book: RouteTask[];
}

const PICK_KINDS: PickKind[] = ['museum', 'landmark', 'church', 'nature', 'beach', 'market', 'craft', 'neighborhood', 'nightlife', 'activity', 'event'];
const TASK_KINDS: RouteTask['kind'][] = ['bed', 'ride', 'ticket'];

export const MAX_STOPS = 30;
const MAX_PICKS = 8;
const MAX_FOOD = 6;
const MAX_RIDES = 4;
const MAX_TASKS = 4;

// ---------------------------------------------------------------------------
// Schema for the model
// ---------------------------------------------------------------------------

const PRICE = amount("Per person, a plain number in the trip's currency; 0 if free, null if unknown");
const STOP: Schema = object({
  town: text('Same town as in the outline'),
  country: text('Country, in English'),
  short: text('What this stop is about, 8 words or fewer'),
  intro: text('Which part of town to stay in and how to use the days, 25 words or fewer'),
  best: object({
    title: text('The one thing that shapes this stay, 6 words or fewer'),
    why: text('What to know about it, 30 words or fewer'),
  }),
  picks: list(object({
    name: text('Full name of the place, nothing else'),
    town: text('The town it is really in'),
    kind: oneOf(PICK_KINDS),
    why: text('Why it is worth it, 12 words or fewer'),
    when: text('"Day trip", or a date such as "November 2" if it only works then; "" otherwise'),
    minutes: amount('How long it takes, in minutes; null if open'),
    price: PRICE,
  }), '5 to 8, best first'),
  food: list(object({
    name: text('Full name of the place, nothing else'),
    why: text('The dish or the mood, 5 words or fewer'),
    price: { type: 'number', description: "What one person usually pays for a meal here, in the trip's currency; your best estimate" },
  }), '4 or 5 places to eat in this town'),
  rides: list(object({
    mode: oneOf(TRANSPORT_MODES),
    from: text('Town or airport'),
    to: text('Town or airport'),
    minutes: amount('Length of the ride itself, in minutes'),
  }), 'The way here from the stop before, one item per ride; empty for the first stop'),
  rideNote: text('What to know about that journey, 12 words or fewer; "" if nothing'),
});

export const ROUTE_SCHEMA = {
  name: 'route',
  schema: object({
    title: text('Trip title, without dates'),
    summary: text("One or two sentences on the trip's shape"),
    outline: list(object({
      town: text('Town they sleep in, in English, without the country'),
      nights: { type: 'integer', description: 'Nights there, 1 or more' },
    }), 'Every stop in order; the nights add up to all nights of the trip'),
    stops: list(STOP, 'One for each entry of the outline, in the same order'),
    book: list(object({
      what: text('What to arrange before leaving, with its date'),
      why: text('Why it can\'t wait, 15 words or fewer'),
      kind: oneOf(TASK_KINDS),
    }), 'At most 4, most urgent first'),
    tips: list(text('One line'), 'At most 3'),
  }),
};

/** Stops that were missing from the first answer. */
export const STOPS_SCHEMA = { name: 'stops', schema: object({ stops: list(STOP, 'Only the stops asked for') }) };

// ---------------------------------------------------------------------------
// Checking what came back, or what was stored
// ---------------------------------------------------------------------------

const rows = <T>(v: unknown, max: number, read: (raw: Raw) => T | undefined): T[] =>
  (Array.isArray(v) ? v : []).filter(isObject).flatMap((raw) => read(raw) ?? []).slice(0, max);

/** One stop, cleaned, or null when there is nothing in it to show. Town and nights are the outline's. */
export function checkStop(raw: unknown, town: string, nights: number, saved = false): RouteStop | null {
  if (!isObject(raw)) return null;
  const picks = rows(raw.picks, MAX_PICKS, (p): RoutePick | undefined => {
    const name = cleanText(p.name, MAX_NAME);
    return name ? {
      name, town: cleanText(p.town, MAX_NAME) || town, kind: oneOfThese(p.kind, PICK_KINDS) ?? 'landmark', why: cleanText(p.why),
      when: cleanText(p.when, 24) || undefined, minutes: cleanNumber(p.minutes), price: cleanNumber(p.price), ...cleanPin(p, saved),
    } : undefined;
  });
  if (picks.length === 0) return null;
  const best = isObject(raw.best) ? { title: cleanText(raw.best.title, MAX_NAME), why: cleanText(raw.best.why) } : undefined;
  return {
    town, nights, country: cleanText(raw.country, 60), short: cleanText(raw.short, MAX_NAME), intro: cleanText(raw.intro),
    best: best?.title ? best : undefined,
    picks,
    food: rows(raw.food, MAX_FOOD, (f): RouteFood | undefined => {
      const name = cleanText(f.name, MAX_NAME);
      return name ? { name, why: cleanText(f.why), price: cleanNumber(f.price), ...cleanPin(f, saved) } : undefined;
    }),
    rides: rows(raw.rides, MAX_RIDES, (r): RouteRide | undefined => {
      const [mode, from, to] = [oneOfThese(r.mode, TRANSPORT_MODES), cleanText(r.from, MAX_NAME), cleanText(r.to, MAX_NAME)];
      return mode && to ? { mode, from, to, minutes: cleanNumber(r.minutes) } : undefined;
    }),
    rideNote: cleanText(raw.rideNote) || undefined,
  };
}

export const checkTasks = (raw: unknown): RouteTask[] => rows(raw, MAX_TASKS, (t) => {
  const what = cleanText(t.what);
  return what ? { what, why: cleanText(t.why), kind: oneOfThese(t.kind, TASK_KINDS) ?? 'ticket' } : undefined;
});

/** A stored route, or null when it doesn't fit a trip of this many days. */
export function readRoute(raw: unknown, days: number): TripRoute | null {
  if (!isObject(raw) || !Array.isArray(raw.stops) || raw.stops.length === 0 || raw.stops.length > MAX_STOPS) return null;
  const stops: RouteStop[] = [];
  for (const s of raw.stops) {
    const town = isObject(s) ? cleanText(s.town, MAX_NAME) : '';
    const nights = isObject(s) ? s.nights : undefined;
    if (!town || typeof nights !== 'number' || !Number.isInteger(nights) || nights < 1) return null;
    const stop = checkStop(s, town, nights, true);
    if (!stop) return null;
    stops.push(stop);
  }
  return nightsOf(stops) === days - 1 ? { stops, book: checkTasks(raw.book) } : null;
}

const nightsOf = (stops: { nights: number }[]) => stops.reduce((sum, s) => sum + s.nights, 0);

/**
 * The days that belong to each stop: from the day they get there up to the
 * day before they move on. The last stop also has the day they go home.
 */
export function stopDays(stops: { nights: number }[], index: number): { from: number; to: number } {
  const from = 1 + nightsOf(stops.slice(0, index));
  return { from, to: from + stops[index].nights - (index === stops.length - 1 ? 0 : 1) };
}

// ---------------------------------------------------------------------------
// The outline
// ---------------------------------------------------------------------------

/** The town a route sleeps in on this day (1-based). */
export const townOn = (stops: { town: string; nights: number }[], day: number): string | undefined =>
  stops.find((_, i) => { const { from, to } = stopDays(stops, i); return day >= from && day <= to; })?.town;

export interface OutlineEntry { town: string; nights: number }

export const readOutline = (raw: unknown[]): OutlineEntry[] => raw.filter(isObject).flatMap((o) => {
  const town = cleanText(o.town, MAX_NAME);
  return town ? [{ town, nights: typeof o.nights === 'number' ? Math.round(o.nights) : 0 }] : [];
}).slice(0, MAX_STOPS);

/** Makes the nights add up: the longest stay gives or takes, and a stop without a night goes. */
export function fitNights(outline: OutlineEntry[], nights: number): OutlineEntry[] {
  const out = outline.map((o) => ({ ...o, nights: Math.max(1, o.nights) })).slice(0, nights);
  while (out.length > 0 && nightsOf(out) !== nights) {
    const longest = out.reduce((a, b) => (b.nights > a.nights ? b : a));
    longest.nights += Math.max(nights - nightsOf(out), 1 - longest.nights);
  }
  return out;
}

/** Every place a stop recommends. */
export const placesAt = (stop: RouteStop): string[] => [...stop.picks, ...stop.food].map((p) => p.name);
