/**
 * Scores the planner on real-world mistakes: 20 trips (tripFacts.ts) go
 * through the same steps as api/itinerary.ts, then factCheck.ts looks for
 * wrong times, wrong towns and impossible days.
 *
 * Usage: npm run eval:facts -- [--id <prefix>] [--repeat <n>] [--out <folder>]
 *        npm run eval:facts -- --from <folder>   scores saved trips again, for free
 *
 * Needs OPENAI_API_KEY and VITE_MAPBOX_TOKEN. Costs one model call per trip or a little more,
 * about $0.40 for all 20. Reads pins; writes nothing to the database except
 * the shared town cache, exactly as a normal request does.
 */
import 'dotenv/config';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { distanceKm, nameMatch, type LatLng, type SearchFeature } from '../../api/lib/placeMatch.js';
import type { GenerationResult } from '../../api/lib/openai.js';
import { checkOrder, isSerious, leaveInTime, missedStops, startState, townOf, townsIn, trimStays } from '../../api/lib/tripChecks.js';
import { placeChecker } from '../../api/lib/placeCheck.js';
import { matchRides } from '../../api/lib/tripRides.js';
import { townFinder } from '../../api/lib/tripTowns.js';
import { readPlan, type TripPlan } from '../../api/lib/tripPlan.js';
import { tripDays } from '../../api/lib/itineraryBudget.js';
import type { TripInput } from '../../api/lib/types.js';
import { checkFacts, townName, venueKey, venuesOf, type Issue, type Lookups, type Venue, type VenueResult } from './factCheck.js';
import { TRIPS } from './tripFacts.js';

process.env.LOG_LEVEL ??= 'info';
// The planner reads MAPBOX_TOKEN when its modules load, hence the late imports.
process.env.MAPBOX_TOKEN ||= process.env.VITE_MAPBOX_TOKEN;
const { logger } = await import('../../api/lib/log.js');
const { openaiModel, anthropicModel, compatible, isCompatible } = await import('../../api/lib/models.js');
const { generateItinerary } = await import('../../api/lib/openai.js');
const { buildTravelContext } = await import('../../api/lib/travelContext.js');
const { fetchPlacesContext } = await import('../../api/lib/placesContext.js');
const { fetchCommunityPins } = await import('../../api/lib/communityPins.js');
const { fetchWeatherContext } = await import('../../api/lib/weatherContext.js');
const { buildPracticalContext } = await import('../../api/lib/practicalContext.js');
const { buildBudgetContext } = await import('../../api/lib/budgetContext.js');
const { geocodeCity } = await import('../../api/lib/geocodeCity.js');

const TRIPS_AT_ONCE = Number(process.env.EVAL_TRIPS_AT_ONCE ?? 4);
/** Search Box allows 10 requests a second. */
const SEARCH_GAP_MS = 130;
/** A venue this close to its town is in the right place. */
const HERE_KM = 40;
/** A town further than this from the whole trip is a wrong lookup. */
const LOST_KM = 600;
/** Missing from Mapbox means little in a town where it doesn't know this share of the venues. */
const PATCHY = 0.25;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

// Token counts only appear in the log line the planner writes.
const tokens = { input: 0, output: 0 };
const logInfo = logger.info.bind(logger) as (...args: unknown[]) => void;
logger.info = ((...args: unknown[]) => {
  const [fields, message] = args as [{ promptTokens?: number; completionTokens?: number }, string];
  if (message === 'LLM: usage') {
    tokens.input += fields.promptTokens ?? 0;
    tokens.output += fields.completionTokens ?? 0;
  } else if (process.env.LOG_LEVEL === 'debug') logInfo(...args);
}) as typeof logger.info;

async function plan(input: TripInput): Promise<GenerationResult> {
  const places = [input.arrival.location, ...(input.stops ?? []), input.departure.location];
  const travelContext = buildTravelContext(input.arrival.location, input.arrival.date, input.departure.date, places);
  const placesContext = await fetchPlacesContext(input.arrival.location, input.departure.location, input.stops);
  const at = placesContext.geocodedCoords.get(input.arrival.location);
  const [communityPinsContext, weatherContext] = await Promise.all([
    fetchCommunityPins(placesContext.geocodedCoords, input.interests),
    at ? fetchWeatherContext(input.arrival.location, at.lat, at.lng, input.arrival.date) : undefined,
  ]);
  return generateItinerary(input, {
    travelContext, placesContext, communityPinsContext, weatherContext,
    practicalContext: buildPracticalContext(travelContext.countryIso2, travelContext.countryName),
    budgetContext: buildBudgetContext(
      travelContext.countryIso2, travelContext.countryName, input.budget, travelContext.currency,
    ),
  });
}

let nextSearch = 0;
async function search(venue: string, near: LatLng, tries = 3): Promise<SearchFeature[]> {
  const wait = nextSearch - Date.now();
  nextSearch = Math.max(Date.now(), nextSearch) + SEARCH_GAP_MS;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const params = new URLSearchParams({
    q: venue.slice(0, 200), access_token: process.env.MAPBOX_TOKEN!, limit: '10', proximity: `${near.lng},${near.lat}`,
  });
  // A dropped connection must not lose a run that was paid for.
  const res = await fetch(`https://api.mapbox.com/search/searchbox/v1/forward?${params}`).catch((error) => {
    if (tries > 1) return null;
    throw error;
  });
  if (!res || (res.status === 429 && tries > 1)) {
    await new Promise((r) => setTimeout(r, 1100));
    return search(venue, near, tries - 1);
  }
  if (!res.ok) throw new Error(`Mapbox answered ${res.status}`);
  return ((await res.json()) as { features?: SearchFeature[] }).features ?? [];
}

/**
 * "elsewhere" only when the exact name is missing near its own town but exists
 * in another town of the trip, which is how the planner mixes them up. A
 * namesake anywhere else proves nothing: Mapbox may just not know the venue.
 */
async function lookUpVenue(v: Venue, towns: Map<string, LatLng>): Promise<{ result: VenueResult; spots: LatLng[] }> {
  const home = towns.get(townName(v.city));
  if (!home) return { result: 'unknown', spots: [] };
  const score = (f: SearchFeature) =>
    Math.max(0, ...[f.properties?.name, f.properties?.name_preferred].map((n) => (n ? nameMatch(v.name, n) : 0)));
  const found = (at: LatLng, features: SearchFeature[], min: number) => features
    .filter((f) => f.geometry?.coordinates && score(f) >= min)
    .map((f) => ({ lat: f.geometry!.coordinates![1], lng: f.geometry!.coordinates![0] }))
    .filter((p) => distanceKm(at, p) <= HERE_KM);
  const spots = found(home, await search(v.name, home), 0.5);
  // Look from the trip's own towns close by as well: search favours what is nearest.
  for (const [town, at] of towns) {
    if (town !== townName(v.city) && distanceKm(home, at) <= HERE_KM) spots.push(...found(at, await search(v.name, at), 0.5));
  }
  if (spots.length > 0) return { result: 'here', spots };
  for (const [town, at] of towns) {
    if (town === townName(v.city) || distanceKm(home, at) <= HERE_KM) continue;
    // Several of them is a chain, which may well have a branch at home too.
    if (found(at, await search(v.name, at), 0.9).length === 1) return { result: 'elsewhere', spots };
  }
  return { result: 'unknown', spots };
}

async function lookUp(input: TripInput, markdown: string): Promise<Lookups> {
  const towns = new Map<string, LatLng>();
  const requested = [input.arrival.location, ...(input.stops ?? []), input.departure.location];
  for (const place of requested) {
    const at = await geocodeCity(place);
    if (at) towns.set(townName(place), at);
  }
  const trip = [...towns.values()];
  const fromTrip = (p: LatLng) => Math.min(...trip.map((t) => distanceKm(t, p)));
  const countries = [...new Set(requested.map((r) => r.split(',').pop()!.trim()))];
  const venues = venuesOf(markdown);
  for (const city of new Set(venues.map((v) => v.city))) {
    if (towns.has(townName(city))) continue;
    const found = await Promise.all(countries.map((c) => geocodeCity(`${city.split(',')[0]}, ${c}`)));
    const [best] = found.filter((p): p is LatLng => p !== null).sort((a, b) => fromTrip(a) - fromTrip(b));
    if (best && fromTrip(best) <= LOST_KM) towns.set(townName(city), best);
  }
  const main = new Map([...towns].filter(([t]) => requested.some((r) => townName(r) === t)));
  const checked = await Promise.all(venues.map(async (v) => {
    const own = towns.get(townName(v.city));
    return { v, town: townName(v.city), ...(await lookUpVenue(v, own ? new Map(main).set(townName(v.city), own) : main)) };
  }));
  const patchy = (town: string) => {
    const all = checked.filter((c) => c.town === town);
    return all.filter((c) => c.result !== 'here').length > all.length * PATCHY;
  };
  return {
    towns,
    venues: new Map(checked.map((c) => [venueKey(c.v), c.result === 'elsewhere' && patchy(c.town) ? 'unknown' : c.result])),
    spots: new Map(checked.map((c) => [venueKey(c.v), c.spots])),
  };
}

/** What the planner's own checks say about the finished trip: what is left after the repairs. */
async function ownChecks(input: TripInput, plan: TripPlan): Promise<{ left: string[]; unreal: string[] }> {
  const known = new Map<string, LatLng>();
  for (const place of [input.arrival.location, ...(input.stops ?? []), input.departure.location]) {
    const at = await geocodeCity(place);
    if (at) known.set(place, at);
  }
  const findTowns = townFinder(input, known);
  let state = startState(townOf(input.arrival.location));
  const checkPlaces = placeChecker(input);
  const left: string[] = [];
  const unreal: string[] = [];
  for (const day of plan.days) {
    if (day.items.length === 0) { left.push(`day ${day.day}: empty`); state = { ...state, here: undefined, freeAt: 0 }; continue; }
    const at = await findTowns(townsIn(day));
    left.push(...(await matchRides(day, at)).problems.map((p) => `day ${day.day}: ${p.fix}`));
    unreal.push(...(await checkPlaces(day, at)).problems.map((p) => `day ${day.day}: ${p.fix}`));
    const { problems, after } = checkOrder(trimStays(day.day === plan.days.length ? leaveInTime(day, input) : day), state, input, at, { lastDay: plan.days.length });
    left.push(...problems.filter(isSerious).map((p) => `day ${day.day}: ${p.fix}`));
    state = after;
  }
  return { left: [...left, ...missedStops(input, state, await findTowns([])).map((s) => `never goes to ${s}`)], unreal };
}

interface Result {
  /** For each meal, whether it has a price. */
  meals: boolean[];
  id: string;
  /** Trains, buses and ferries between towns. */
  rides: string[];
  /** From ownChecks(). */
  left: string[];
  /** Places in a launch city that neither source knows. */
  unreal: string[];
  seconds: number;
  error?: string;
  issues: Issue[];
  venues: number;
  unconfirmed: string[];
  unplacedTowns: string[];
  days: number;
  /** Only for freshly planned trips. */
  retriedDays: number[];
  failedDays: number[];
}

async function run(id: string, input: TripInput, file: string, saved?: string): Promise<Result> {
  const start = Date.now();
  let markdown = '';
  let error: string | undefined;
  let trip: TripPlan | null = null;
  const form = { days: tripDays(input), retriedDays: [] as number[], failedDays: [] as number[] };
  try {
    if (saved) {
      markdown = readFileSync(join(saved, `${file}.md`), 'utf8');
      const json = join(saved, `${file}.json`);
      if (existsSync(json)) trip = readPlan(JSON.parse(readFileSync(json, 'utf8')));
    } else {
      const result = await plan(input);
      ({ markdown, retriedDays: form.retriedDays, failedDays: form.failedDays } = result);
      trip = result.plan;
      writeFileSync(join(out, `${file}.json`), JSON.stringify(result.plan, null, 2));
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const seconds = (Date.now() - start) / 1000;
  if (!saved) writeFileSync(join(out, `${file}.md`), markdown);
  if (error) return { id: file, seconds, error, left: [], unreal: [], rides: [], meals: [], issues: [], venues: 0, unconfirmed: [], unplacedTowns: [], ...form };

  const lookups = await lookUp(input, markdown);
  const venues = venuesOf(markdown);
  return {
    id: file, seconds, ...form,
    ...(trip ? await ownChecks(input, trip) : { left: [], unreal: [] }),
    rides: (trip?.days ?? []).flatMap((d) => d.items.flatMap((i) => (i.type === 'transport' && i.mode !== 'flight' && i.mode !== 'car' && i.from.town !== i.to.town
      ? [`${i.timing} day ${d.day} ${i.time} ${i.mode} ${i.line ?? ''} ${i.from.name} (${i.from.town}) to ${i.to.name} (${i.to.town}), ${i.minutes} min`] : []))),
    meals: (trip?.days ?? []).flatMap((d) => d.items.flatMap((i) => (i.type === 'meal' ? [i.pick.price !== undefined && i.pick.price > 0] : []))),
    issues: checkFacts(input, markdown, lookups),
    venues: venues.length,
    unconfirmed: venues.filter((v) => lookups.venues.get(venueKey(v)) === 'unknown').map((v) => `${v.name} (${v.city})`),
    unplacedTowns: [...new Set(venues.map((v) => townName(v.city)))].filter((t) => !lookups.towns.has(t)),
  };
}

const saved = arg('--from');
const out = saved ?? arg('--out') ?? 'eval-facts';
const repeat = Number(arg('--repeat') ?? 1);
const only = arg('--id');
mkdirSync(out, { recursive: true });

const jobs = TRIPS.filter((t) => !only || t.id.startsWith(only)).flatMap((t) =>
  Array.from({ length: repeat }, (_, n) => ({ ...t, file: repeat > 1 ? `${t.id}-${n + 1}` : t.id })));
const results: Result[] = [];
const queue = [...jobs];
await Promise.all(Array.from({ length: TRIPS_AT_ONCE }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) {
    const r = await run(job.id, job.input, job.file, saved);
    results.push(r);
    console.error(`${r.error ? `FAILED ${r.error}` : 'done'} ${r.id} ${r.seconds.toFixed(0)}s`);
  }
}));
results.sort((a, b) => jobs.findIndex((j) => j.file === a.id) - jobs.findIndex((j) => j.file === b.id));

const MISTAKES = ['wrong time', 'wrong town', 'impossible day', 'left out'] as const;
const planned = results.filter((r) => !r.error);
const mistakes = (r: Result) => r.issues.filter((i) => i.kind !== 'repeated sight');
const sum = (f: (r: Result) => number) => planned.reduce((n, r) => n + f(r), 0);

for (const r of planned) {
  console.log(`\n${r.id}: ${mistakes(r).length} mistakes`);
  for (const i of r.issues) console.log(`  day ${i.day} [${i.kind}] ${i.what}\n      > ${i.line.slice(0, 170)}`);
  for (const u of r.unreal) console.log(`  place not found: ${u}`);
  for (const ride of r.rides) console.log(`  ride: ${ride}`);
  for (const l of r.left) console.log(`  own check: ${l}`);
  if (r.unplacedTowns.length > 0) console.log(`  towns not found: ${r.unplacedTowns.join(', ')}`);
}

const wanted = process.env.LLM_PROVIDER?.toLowerCase() ?? '';
const provider = wanted === 'anthropic' ? anthropicModel() : isCompatible(wanted) ? compatible(wanted).model : openaiModel();
console.log(`\n=== ${saved ? `saved trips in ${saved}` : provider}`);
console.log(`Trips without mistakes: ${planned.filter((r) => mistakes(r).length === 0).length} of ${results.length}`);
for (const kind of MISTAKES) {
  console.log(`  ${kind}: ${sum((r) => r.issues.filter((i) => i.kind === kind).length)} in ${planned.filter((r) => r.issues.some((i) => i.kind === kind)).length} trips`);
}
console.log(`Trips the planner's own checks pass: ${planned.filter((r) => r.left.length === 0).length} of ${results.length}, ${sum((r) => r.left.length)} problems left`);
console.log(`Launch city places that can't be found: ${sum((r) => r.unreal.length)} in ${planned.filter((r) => r.unreal.length > 0).length} trips`);
const checked = (r: Result) => r.rides.filter((x) => x.startsWith('checked')).length;
console.log(`Rides between towns from a timetable: ${sum(checked)} of ${sum((r) => r.rides.length)}`);
console.log(`Meals with a price: ${sum((r) => r.meals.filter(Boolean).length)} of ${sum((r) => r.meals.length)}`);
console.log(`Repeated sights (not counted): ${sum((r) => r.issues.length - mistakes(r).length)}`);
console.log(`Venues Mapbox couldn't confirm (not counted): ${sum((r) => r.unconfirmed.length)} of ${sum((r) => r.venues)}`);
if (!saved) {
  console.log(`Failed to plan: ${results.length - planned.length}`);
  const [days, bad] = [sum((r) => r.days), sum((r) => r.failedDays.length)];
  console.log(`Days that fit the form: ${days - bad} of ${days}, ${sum((r) => r.retriedDays.length)} asked for again`);
  const times = planned.map((r) => r.seconds).sort((a, b) => a - b);
  console.log(`Seconds per trip: median ${times[Math.floor(times.length / 2)]?.toFixed(0)}, slowest ${times[times.length - 1]?.toFixed(0)}`);
  console.log(`Tokens: ${tokens.input} in, ${tokens.output} out`);
}
writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 2));
