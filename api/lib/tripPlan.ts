/**
 * The form the planner fills in: a trip as days, and a day as stops, meals,
 * transport legs and short hops. The model gets the JSON schema; every day it
 * sends goes through checkDay() before anyone sees it, because not every
 * provider holds a model to a schema.
 */

import {
  amount, cleanNumber, cleanPin, cleanText, isObject, list, MAX_NAME, object, oneOf, oneOfThese, text, TRANSPORT_MODES, type Raw, type Schema,
} from './tripFields.js';
import { readRoute, type RouteStop, type RouteTask, type TripRoute } from './tripRoute.js';

export { cleanText } from './tripFields.js';

export type StopKind = 'sight' | 'activity' | 'nightlife' | 'stay' | 'rest' | 'hub';
export type MealKind = 'breakfast' | 'lunch' | 'dinner';
export type TransportMode = 'train' | 'bus' | 'flight' | 'ferry' | 'car';
export type HopMode = 'walk' | 'metro' | 'tram' | 'bus' | 'train' | 'taxi' | 'boat' | 'bike';

export interface StopItem {
  type: 'stop';
  /** "09:00" */
  time: string;
  /** Words that read before the name, such as "Arrive at". */
  lead?: string;
  name: string;
  town: string;
  /** A `rest` has no place of its own, and a `hub` is a station, port or airport. */
  kind: StopKind;
  why: string;
  minutes?: number;
  /** Per person, in the trip's currency. 0 is free, missing is unknown. */
  price?: number;
  /** At most one per trip. */
  dontMiss?: boolean;
  /** The nook pin with this name, if there is one. Set by our code. */
  pinId?: string;
}

export interface MealChoice {
  name: string;
  why: string;
  price?: number;
  pinId?: string;
}

export interface MealItem {
  type: 'meal';
  time: string;
  meal: MealKind;
  town: string;
  pick: MealChoice;
  second?: MealChoice;
}

export interface TransportEnd {
  name: string;
  town: string;
}

export interface TransportItem {
  type: 'transport';
  time: string;
  mode: TransportMode;
  from: TransportEnd;
  to: TransportEnd;
  minutes?: number;
  price?: number;
  note?: string;
  /** "checked" means our code found this departure in a timetable. The model can't say so. */
  timing: 'estimated' | 'checked';
  /** For a checked departure: "EC 43", and the day we read the timetable (YYYY-MM-DD). */
  line?: string;
  checkedOn?: string;
  /** Minutes the clock at the end is ahead of the one at the start (behind, when negative). */
  clockChange?: number;
}

/** Minutes from the departure to the arrival, as the clocks at both ends show them. */
export const clockMinutes = (ride: TransportItem) => (ride.minutes === undefined ? undefined : ride.minutes + (ride.clockChange ?? 0));

/** Getting from the item before to the item after, inside one town. */
export interface HopItem {
  type: 'hop';
  mode: HopMode;
  /** "line 28", "tram M10" */
  line?: string;
  minutes: number;
}

export type TripItem = StopItem | MealItem | TransportItem | HopItem;

export interface TripDay {
  /** 1-based. */
  day: number;
  /** YYYY-MM-DD */
  date: string;
  title: string;
  /** Missing on the last day. */
  sleepIn?: string;
  /** A closure or holiday that touches this day. */
  warning?: string;
  /** Empty when the planner couldn't get this day right. */
  items: TripItem[];
}

/** Which of nook's two planners wrote a trip. Their models are in models.ts. */
export type Planner = 'premium' | 'standard';
const PLANNERS: Planner[] = ['premium', 'standard'];

export interface TripPlan {
  version: 1;
  /** Missing for trips from before there were two. */
  planner?: Planner;
  title: string;
  summary: string;
  /** ISO 4217 */
  currency: string;
  days: TripDay[];
  tips: string[];
  /** A trip planned by stops. Its days are empty until the traveler has a stop planned day by day. */
  route?: TripRoute;
}

const STOP_KINDS: StopKind[] = ['sight', 'activity', 'nightlife', 'stay', 'rest', 'hub'];
const MEALS: MealKind[] = ['breakfast', 'lunch', 'dinner'];
const HOP_MODES: HopMode[] = ['walk', 'metro', 'tram', 'bus', 'train', 'taxi', 'boat', 'bike'];

// ---------------------------------------------------------------------------
// Schema for the model. Only keywords every provider takes: no lengths,
// ranges or patterns. checkDay() covers those. "" stands for "none".
// ---------------------------------------------------------------------------

const TIME = text('24-hour start time, HH:MM');
const PRICE = amount("Price per person as a plain number in the trip's currency; 0 if free, null if unknown");
const TOWN = text('The town or city this is really in, in English, without the country');
const choice = () => object({
  name: text('Full name of the place, nothing else'),
  why: text('A few words: dish, vibe or who goes there'),
  // Never null: one model left out nearly every price when it could.
  price: { type: 'number', description: "What one person usually pays for this meal here, in the trip's currency; your best estimate" },
});
const end = () => object({ name: text('Full name of the station, port, airport or stop'), town: TOWN });

const ITEM: Schema = {
  anyOf: [
    object({
      type: oneOf(['stop']),
      time: TIME,
      lead: text('Words to read before the name, such as "Arrive at" or "Check in at"; "" if none'),
      name: text('Full name of the place, nothing else'),
      town: TOWN,
      kind: oneOf(STOP_KINDS, 'hub is a station, port or airport; stay is a named hostel or hotel; rest is free time, or a check-in with no named place'),
      why: text('Why it is worth it, 15 words or fewer'),
      minutes: amount('How long to stay, in minutes; null if open'),
      price: PRICE,
      dontMiss: { type: 'boolean', description: 'true for exactly one stop in the whole trip' },
    }),
    object({
      type: oneOf(['meal']),
      time: TIME,
      meal: oneOf(MEALS),
      town: text('The town the traveler is in at this time. Both places are in it'),
      pick: choice(),
      second: choice(),
    }),
    object({
      type: oneOf(['transport']),
      time: text('24-hour departure time, HH:MM'),
      mode: oneOf(TRANSPORT_MODES),
      from: end(),
      to: end(),
      minutes: amount('Length of the ride itself, in minutes'),
      price: PRICE,
      note: text('Train name, change or booking tip, 12 words or fewer; "" if none'),
    }),
    object({
      type: oneOf(['hop']),
      mode: oneOf(HOP_MODES),
      line: text('Line number or name; "" if none'),
      minutes: { type: 'number' },
    }),
  ],
};

const DAY: Schema = object({
  day: { type: 'integer', description: 'Day number, from 1' },
  title: text('Short theme of the day'),
  sleepIn: text('Town where the traveler sleeps that night; "" on the last day'),
  warning: text('A holiday or closure on this exact date that changes the plan; "" on a normal day'),
  items: list(ITEM, 'In time order'),
});

export const TRIP_SCHEMA = {
  name: 'trip',
  schema: object({
    title: text('Trip title, without dates'),
    summary: text("One or two sentences on the trip's shape"),
    days: list(DAY),
    tips: list(text('One line'), 'At most 4'),
  }),
};

/** The days of one stop of a route. */
export const DAYS_SCHEMA = { name: 'days', schema: object({ days: list(DAY, 'Only the days asked for') }) };
export const DAY_SCHEMA = { name: 'day', schema: object({ days: list(DAY, 'Exactly one day') }) };

// ---------------------------------------------------------------------------
// Checking what came back
// ---------------------------------------------------------------------------

const MAX_ITEMS = 30;
function cleanTime(v: unknown): string | undefined {
  const m = typeof v === 'string' ? v.trim().match(/^(\d{1,2}):(\d{2})$/) : null;
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return undefined;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/** Only our own code can say that a time is from a timetable, never the model. */
function cleanTiming(v: Raw, saved: boolean): Pick<TransportItem, 'timing' | 'line' | 'checkedOn' | 'clockChange'> {
  if (!saved || v.timing !== 'checked') return { timing: 'estimated' };
  const on = cleanText(v.checkedOn, 10);
  return {
    timing: 'checked', line: cleanText(v.line, 60) || undefined,
    checkedOn: /^\d{4}-\d{2}-\d{2}$/.test(on) && !Number.isNaN(Date.parse(on)) ? on : undefined,
    clockChange: typeof v.clockChange === 'number' && Math.abs(v.clockChange) <= 180 && v.clockChange !== 0 ? Math.round(v.clockChange) : undefined,
  };
}

function cleanChoice(v: unknown, saved: boolean): MealChoice | undefined {
  if (!isObject(v)) return undefined;
  const name = cleanText(v.name, MAX_NAME);
  return name ? { name, why: cleanText(v.why), price: cleanNumber(v.price), ...cleanPin(v, saved) } : undefined;
}

function checkItem(raw: unknown, index: number, problems: string[], saved: boolean): TripItem | undefined {
  const first = index === 0;
  const bad = (what: string) => { problems.push(`item ${index + 1}: ${what}`); return undefined; };
  if (!isObject(raw)) return bad('is not an object');

  if (raw.type === 'hop') {
    const mode = oneOfThese(raw.mode, HOP_MODES);
    const minutes = cleanNumber(raw.minutes);
    if (!mode || minutes === undefined) return bad('a hop needs a mode and minutes');
    return { type: 'hop', mode, line: cleanText(raw.line, MAX_NAME) || undefined, minutes };
  }

  const time = cleanTime(raw.time);
  if (!time) return bad(`needs a time as HH:MM, not "${cleanText(raw.time, 20)}"`);

  if (raw.type === 'stop') {
    const name = cleanText(raw.name, MAX_NAME);
    const town = cleanText(raw.town, MAX_NAME);
    // "Your hostel" can't be looked up on a map.
    const kind = /^your\b/i.test(name) ? 'rest' : oneOfThese(raw.kind, STOP_KINDS);
    if (!name) return bad('needs a name');
    if (!town) return bad(`${name} needs its town`);
    if (!kind) return bad(`${name} needs a kind`);
    return {
      type: 'stop', time, lead: cleanText(raw.lead, 40) || undefined, name, town, kind, why: cleanText(raw.why),
      minutes: cleanNumber(raw.minutes), price: cleanNumber(raw.price), dontMiss: raw.dontMiss === true || undefined, ...cleanPin(raw, saved),
    };
  }
  if (raw.type === 'meal') {
    const meal = oneOfThese(raw.meal, MEALS);
    const town = cleanText(raw.town, MAX_NAME);
    const pick = cleanChoice(raw.pick, saved);
    if (!meal) return bad('needs to be breakfast, lunch or dinner');
    if (!town) return bad(`${meal} needs its town`);
    if (!pick) return bad(`${meal} needs a named place`);
    return { type: 'meal', time, meal, town, pick, second: cleanChoice(raw.second, saved) };
  }
  if (raw.type === 'transport') {
    const mode = oneOfThese(raw.mode, TRANSPORT_MODES);
    const ends = [raw.from, raw.to].map((e) => (isObject(e)
      ? { name: cleanText(e.name, MAX_NAME), town: cleanText(e.town, MAX_NAME) }
      : { name: '', town: '' }));
    if (!mode) return bad('transport needs a mode');
    if (ends.some((e) => !e.town)) return bad('transport needs the town at both ends');
    const [from, to] = ends.map((e) => ({ name: e.name || e.town, town: e.town }));
    // Landing or leaving, written as a ride: the traveler is just there.
    if (from.name === to.name) {
      return { type: 'stop', time, lead: first ? 'Arrive at' : 'Depart from', ...from, kind: 'hub', why: cleanText(raw.note) };
    }
    if (mode === 'flight' && from.town === to.town) return bad(`no flight goes from ${from.name} to ${to.name}; say how the traveler gets there`);
    return {
      type: 'transport', time, mode, from, to, minutes: cleanNumber(raw.minutes), price: cleanNumber(raw.price),
      note: cleanText(raw.note) || undefined, ...cleanTiming(raw, saved),
    };
  }
  return bad('has an unknown type');
}

/**
 * The model sometimes lists a ride after the place it leads to. Items go by
 * their time; a hop stays in front of the item it leads to, and a night out
 * past midnight stays at the end.
 */
function inTimeOrder(items: TripItem[]): TripItem[] {
  const groups: { at: number; items: TripItem[] }[] = [];
  let hops: TripItem[] = [];
  let evening = false;
  for (const item of items) {
    if (item.type === 'hop') { hops.push(item); continue; }
    const [h, m] = item.time.split(':').map(Number);
    groups.push({ at: h * 60 + m + (evening && h < 5 ? 24 * 60 : 0), items: [...hops, item] });
    hops = [];
    evening ||= h >= 18;
  }
  return [...groups.sort((a, b) => a.at - b.at).flatMap((g) => g.items), ...hops];
}

/**
 * A clean day, or everything that is wrong with it. The date is ours, never the
 * model's. `saved` keeps the links to nook pins, which the model can't make.
 */
export function checkDay(raw: unknown, day: number, date: string, saved = false): { day: TripDay } | { problems: string[] } {
  if (!isObject(raw)) return { problems: ['the day is missing'] };
  const problems: string[] = [];
  const list = Array.isArray(raw.items) ? raw.items.slice(0, MAX_ITEMS) : [];
  const items = list
    .map((item, i) => checkItem(item, i, problems, saved))
    .filter((i): i is TripItem => i !== undefined);
  if (!items.some((i) => i.type !== 'hop') && problems.length === 0) problems.push('the day has no stops');
  if (problems.length > 0) return { problems };
  return {
    day: {
      day, date, title: cleanText(raw.title, MAX_NAME), sleepIn: cleanText(raw.sleepIn, MAX_NAME) || undefined,
      warning: cleanText(raw.warning) || undefined, items: inTimeOrder(items),
    },
  };
}

/** The date of a day of the trip, as YYYY-MM-DD. */
export function dateOfDay(arrival: string, day: number): string {
  const date = new Date(`${arrival}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + day - 1);
  return date.toISOString().slice(0, 10);
}

const MAX_DAYS = 90;

/**
 * A trip that was sent to us or read back from storage, cleaned, or null if it
 * isn't one. People can write their own rows, so this runs on every read too.
 */
export function readPlan(raw: unknown): TripPlan | null {
  if (!isObject(raw) || raw.version !== 1 || !Array.isArray(raw.days)) return null;
  const currency = cleanText(raw.currency, 3);
  const start = isObject(raw.days[0]) ? cleanText(raw.days[0].date, 10) : '';
  if (!/^[A-Z]{3}$/.test(currency) || !/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(start))) return null;
  if (raw.days.length > MAX_DAYS) return null;
  const days: TripDay[] = [];
  for (const [i, entry] of raw.days.entries()) {
    const date = dateOfDay(start, i + 1);
    if (!isObject(entry) || entry.day !== i + 1) return null;
    if (Array.isArray(entry.items) && entry.items.length === 0) {
      days.push(emptyDay(i + 1, date));
      continue;
    }
    const checked = checkDay(entry, i + 1, date, true);
    if ('problems' in checked) return null;
    days.push(checked.day);
  }
  const route = raw.route === undefined ? undefined : readRoute(raw.route, days.length);
  if (route === null) return null;
  return {
    ...(route && { route }),
    version: 1, planner: oneOfThese(raw.planner, PLANNERS), title: cleanText(raw.title, MAX_NAME), summary: cleanText(raw.summary, 400), currency, days,
    tips: (Array.isArray(raw.tips) ? raw.tips : []).slice(0, 10).map((t) => cleanText(t)).filter(Boolean),
  };
}

/** Holds the place of a day the planner couldn't get right. */
export const emptyDay = (day: number, date: string): TripDay => ({ day, date, title: '', items: [] });

/** The trip with one day swapped. The don't-miss moment stays where it was. */
export function withDay(plan: TripPlan, day: TripDay): TripPlan {
  const rest = plan.days.filter((d) => d.day !== day.day);
  const taken = rest.some((d) => d.items.some((i) => i.type === 'stop' && i.dontMiss));
  const swapped = taken ? { ...day, items: day.items.map((i) => (i.type === 'stop' ? { ...i, dontMiss: undefined } : i)) } : day;
  return { ...plan, days: [...rest, swapped].sort((a, b) => a.day - b.day) };
}

/** New days for a trip that has none there yet. A day the traveler may have changed since stays. */
export const fillDays = (plan: TripPlan, days: TripDay[]): TripPlan =>
  days.reduce((p, d) => (p.days[d.day - 1]?.items.length === 0 ? withDay(p, d) : p), plan);

/** The trip as it grows, piece by piece. Pieces that aren't part of the trip itself leave it as it is. */
export function addToPlan(plan: TripPlan | null, event: TripEvent): TripPlan | null {
  if (event.type === 'start') {
    const { title, summary, currency, planner, stops } = event;
    return { version: 1, planner, title, summary, currency, days: [], tips: [], ...(stops !== undefined && { route: { stops: [], book: [] } }) };
  }
  if (!plan) return null;
  if (event.type === 'day') return { ...plan, days: [...plan.days, event.day] };
  if (event.type === 'tips') return { ...plan, tips: event.tips };
  if (event.type === 'stop' && plan.route) return { ...plan, route: { ...plan.route, stops: [...plan.route.stops, event.stop] } };
  if (event.type === 'book' && plan.route) return { ...plan, route: { ...plan.route, book: event.book } };
  return plan;
}

/** What the planner sends the app, one JSON object per line. */
export type TripEvent =
  /** `stops`: this trip is a route, with that many stops. */
  | { type: 'start'; title: string; summary: string; currency: string; planner?: Planner; stops?: number }
  | { type: 'stop'; stop: RouteStop }
  | { type: 'book'; book: RouteTask[] }
  | { type: 'day'; day: TripDay }
  | { type: 'tips'; tips: string[] }
  /** The trip is in the traveler's trips now, under this id. */
  | { type: 'saved'; id: string; title: string }
  | { type: 'end' }
  | { type: 'error'; message: string };

export const TRIP_EVENTS_TYPE = 'application/x-ndjson';

/** A whole trip as the events that would have built it. */
export const planEvents = (plan: TripPlan): TripEvent[] => [
  { type: 'start', title: plan.title, summary: plan.summary, currency: plan.currency, planner: plan.planner, ...(plan.route && { stops: plan.route.stops.length }) },
  ...plan.days.map((day): TripEvent => ({ type: 'day', day })),
  ...(plan.route ? [...plan.route.stops.map((stop): TripEvent => ({ type: 'stop', stop })), { type: 'book' as const, book: plan.route.book }] : []),
  { type: 'tips', tips: plan.tips },
  { type: 'end' },
];
