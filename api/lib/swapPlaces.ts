/**
 * Other places for one moment of a planned day: nook pins near the town, then
 * ideas from the model that pass the same "does it exist" check as a new trip.
 */
import { queryPinsNear } from './communityPins.js';
import { geocodeCity } from './geocodeCity.js';
import { validateTripInput } from './inputValidation.js';
import { fixItineraryStyle } from './itineraryStyle.js';
import { streamCompletion } from './llm.js';
import { logger } from './log.js';
import { placeChecker } from './placeCheck.js';
import { distanceKm, keyWords, type LatLng } from './placeMatch.js';
import { findInTown, searchPlace } from './placeSearch.js';
import { plain, type Positions } from './tripChecks.js';
import { cleanText, type MealKind, type StopKind, type TripDay, type TripItem } from './tripPlan.js';
import { townFinder } from './tripTowns.js';
import type { TripInput } from './types.js';
import type { NewPlace, SwapOptions, SwapRequest } from './tripEdit.js';

export const SWAP_LIMITS = { wishChars: 200, used: 200 } as const;
const MAX_PINS = 2;
const MAX_IDEAS = 3;
const PINS_ASKED = 60;
const MAX_TOKENS = 1200;
/** How far a pin may be from what it replaces or from what is around it, and from the centre when those can't be found. */
const PIN_KM = 2.5;
/** People walk less far to eat. */
const MEAL_KM = 1.5;
const CENTER_KM = 4;
/** Further from the centre than this, a found position is more likely a namesake. */
const TRUSTED_KM = 20;
const MIN_IDEAS = 2;

const MEALS: MealKind[] = ['breakfast', 'lunch', 'dinner'];
const KINDS: StopKind[] = ['sight', 'activity', 'nightlife', 'stay'];
const PIN_KINDS: Record<string, StopKind> = { nightlife: 'nightlife', stay: 'stay' };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: unknown, max: number) => (Array.isArray(v) ? v : []).map((t) => cleanText(t, 120)).filter(Boolean).slice(0, max);
const same = (name: string) => plain(name).toLowerCase();
/** "Luini" is "Panzerotti Luini". */
function samePlace(a: string, b: string): boolean {
  if (same(a) === same(b)) return true;
  const [x, y] = [keyWords(a), keyWords(b)].sort((p, q) => p.length - q.length);
  return x.length > 0 && x.every((w) => y.includes(w));
}

export function parseSwap(raw: unknown): SwapRequest | { error: string } {
  if (!isObject(raw) || !isObject(raw.trip)) return { error: 'trip is required' };
  const sent = raw.trip;
  const end = (v: unknown) => (isObject(v) ? { location: cleanText(v.location, 200), date: cleanText(v.date, 10) } : { location: '', date: '' });
  // Only what the question needs: anything else in the body goes nowhere.
  const trip: TripInput = {
    arrival: end(sent.arrival), departure: end(sent.departure), stops: texts(sent.stops, 20), interests: texts(sent.interests, 20),
    travelPace: (cleanText(sent.travelPace, 20) || undefined) as TripInput['travelPace'], budget: (cleanText(sent.budget, 20) || undefined) as TripInput['budget'],
  };
  // A trip of one day can be changed too.
  const wrong = validateTripInput(trip).filter((e) => e.field !== 'dates');
  if (wrong.length > 0) return { error: `${wrong[0].field}: ${wrong[0].message}` };
  const town = cleanText(raw.town, 120);
  const name = cleanText(raw.name, 120);
  const time = cleanText(raw.time, 5);
  const date = cleanText(raw.date, 10);
  if (!town || !name) return { error: 'town and name are required' };
  if (!/^\d{2}:\d{2}$/.test(time) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'date and time are required' };
  const currency = cleanText(raw.currency, 3);
  return {
    trip,
    town, name, time, date,
    meal: MEALS.find((m) => m === raw.meal),
    kind: KINDS.find((k) => k === raw.kind),
    near: texts(raw.near, 4),
    used: texts(raw.used, SWAP_LIMITS.used),
    currency: /^[A-Z]{3}$/.test(currency) ? currency : 'EUR',
    wish: cleanText(raw.wish, SWAP_LIMITS.wishChars) || undefined,
  };
}

const text = (description: string) => ({ type: 'string', description });
const SCHEMA = {
  name: 'places',
  schema: {
    type: 'object', required: ['places'], additionalProperties: false,
    properties: {
      places: {
        type: 'array', description: 'Six places, the best fit first',
        items: {
          type: 'object', required: ['name', 'kind', 'why', 'price'], additionalProperties: false,
          properties: {
            name: text('Full name of the place, nothing else'),
            kind: { type: 'string', enum: ['meal', ...KINDS] },
            why: text('Why it is worth it, 12 words or fewer'),
            price: { type: 'number', description: 'What one person usually pays there, as a plain number; your best estimate, 0 only if it is free' },
          },
        },
      },
    },
  },
};

const SYSTEM = `You help a budget traveler replace one place in a planned day.
- Suggest six real places that exist today, by the exact name on the map. Never invent one. If unsure that a place exists, leave it out.
- All of them are in the town given, and open on that weekday at that time and for the hour after it. If a place closes early or keeps odd days, leave it out.
- Never the place to replace, also not under a longer or shorter name.
- All of them within a 15-minute walk of what comes before or after, or of the place to replace. Leave out anything in another part of town, and any branch you are not sure of.
- Make them different from each other.
- Plain words, no marketing.`;

function question(r: SwapRequest, pins: { name: string }[]): string {
  const weekday = new Date(`${r.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
  const what = r.meal ? `a place for ${r.meal}` : r.kind === 'stay' ? 'a place to sleep' : r.kind === 'nightlife' ? 'a place to go out' : 'something to see or do';
  return [
    `Find ${what} in ${r.town}, on ${weekday} ${r.date} at ${r.time}, instead of "${r.name}".`,
    `The trip goes from ${r.trip.arrival.location} to ${r.trip.departure.location}.`,
    ...(r.near.length > 0 ? [`Before and after it: ${r.near.join('; ')}.`] : []),
    `Prices in ${r.currency}.`,
    ...(r.trip.budget ? [`Budget: ${r.trip.budget}.`] : []),
    ...(r.trip.interests?.length ? [`Interests: ${r.trip.interests.join(', ')}.`] : []),
    ...(r.wish ? [`The traveler asks for: "${r.wish}". This comes first.`] : []),
    ...(pins.length > 0 ? [`Other travelers recommend these. Use one, by the same name, if it fits: ${pins.map((p) => p.name).join('; ')}.`] : []),
    ...(r.used.length > 0 ? [`Not these, they are in the trip already: ${r.used.join('; ')}.`] : []),
  ].join('\n');
}

async function ideasFor(r: SwapRequest, pins: { id: string; name: string }[]): Promise<NewPlace[]> {
  let answer = '';
  const messages = [{ role: 'system' as const, content: SYSTEM }, { role: 'user' as const, content: question(r, pins) }];
  for await (const delta of streamCompletion(messages, { maxTokens: MAX_TOKENS, temperature: 0.7, schema: SCHEMA })) answer += delta;
  const found = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)) as { places?: unknown };
  return (Array.isArray(found.places) ? found.places : []).filter(isObject).flatMap((p) => {
    const name = cleanText(p.name, 120);
    if (!name) return [];
    return [{
      name, why: fixItineraryStyle(cleanText(p.why)).text,
      price: typeof p.price === 'number' && p.price >= 0 ? p.price : undefined,
      kind: r.meal ? undefined : KINDS.find((k) => k === p.kind) ?? r.kind ?? 'sight',
      pinId: pins.find((pin) => same(pin.name) === same(name))?.id,
    }];
  });
}

function pinCategories(r: SwapRequest): string[] {
  if (r.meal) return r.meal === 'breakfast' ? ['cafe'] : ['food'];
  if (r.kind === 'nightlife' || r.kind === 'stay') return [r.kind];
  return ['sight', 'viewpoint', 'nature', 'beach'];
}

/** Without a known position, or when something can't be reached, there are just fewer options. */
export async function swapOptions(r: SwapRequest): Promise<SwapOptions> {
  const places = [r.trip.arrival.location, ...(r.trip.stops ?? []), r.trip.departure.location];
  const known = new Map<string, LatLng>();
  await Promise.all([...new Set(places)].map(async (place) => {
    const point = await geocodeCity(place).catch(() => null);
    if (point) known.set(place, point);
  }));
  const at: Positions = await townFinder(r.trip, known)([r.town]).catch(() => new Map());
  const center = at.get(r.town);

  const taken = [r.name, ...r.used];
  const fresh = <T extends { name: string }>(list: T[]) => list.filter((p) => {
    if (taken.some((t) => samePlace(t, p.name))) return false;
    taken.push(p.name);
    return true;
  });

  const [around, all] = center
    ? await Promise.all([
      Promise.all([r.name, ...r.near].map((name) => searchPlace(name, center).catch(() => null))),
      queryPinsNear(center, pinCategories(r), PINS_ASKED),
    ])
    : [[], []];
  const spots = around.filter((p): p is LatLng => p !== null);
  const reach = r.meal ? MEAL_KM : PIN_KM;
  const near = center ? all.filter((p) => (spots.length > 0 ? spots.some((s) => distanceKm(p, s) <= reach) : distanceKm(p, center) <= CENTER_KM)) : [];
  const candidates = near.filter((p) => !taken.some((t) => samePlace(t, p.name))).slice(0, 15);
  // A wish needs judgement, so then the model picks from the pins too.
  const pins: NewPlace[] = r.wish ? [] : fresh(candidates.slice(0, MAX_PINS))
    .map((p) => ({ name: p.name, why: '', pinId: p.id, ...(!r.meal && { kind: PIN_KINDS[p.category] ?? 'sight' }) }));

  let ideas: NewPlace[] = [];
  try {
    ideas = fresh(await ideasFor(r, r.wish ? candidates : []));
  } catch (error) {
    if (pins.length === 0) throw error;
    logger.warn({ err: error instanceof Error ? error.message : error }, 'SWAP: No ideas from the model');
  }
  const check = placeChecker(r.trip, { pins: { pins: near } });
  const real = await Promise.all(ideas.map(async (p) => {
    const item: TripItem = r.meal
      ? { type: 'meal', time: r.time, meal: r.meal, town: r.town, pick: p }
      : { type: 'stop', time: r.time, name: p.name, town: r.town, kind: p.kind ?? 'sight', why: p.why };
    const day: TripDay = { day: 1, date: r.date, title: '', items: [item] };
    return (await check(day, at)).problems.length === 0;
  }));
  const found = ideas.filter((_, i) => real[i]);
  const far = await Promise.all(found.map(async (p) => {
    if (!center || spots.length === 0) return false;
    const point = await findInTown(p.name, center).catch(() => null);
    return point !== null && distanceKm(point, center) <= TRUSTED_KM && !spots.some((s) => distanceKm(point, s) <= reach);
  }));
  // Better a walk than nothing to choose from.
  const close = found.filter((_, i) => !far[i]);
  const rest = found.filter((_, i) => far[i]).slice(0, Math.max(0, MIN_IDEAS - close.length));
  return { pins, ideas: [...close, ...rest].slice(0, MAX_IDEAS) };
}
