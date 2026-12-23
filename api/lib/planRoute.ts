/**
 * Plans a trip by stops. The model first writes an outline, the towns with
 * their nights, and starts over when that can't work. Then every stop is
 * checked and sent on as it arrives.
 */
import type { CommunityPinsContext } from './communityPins.js';
import { createDayStream } from './dayStream.js';
import { tripDays } from './itineraryBudget.js';
import { fixItineraryStyle } from './itineraryStyle.js';
import { streamCompletion, type LLMMessage } from './llm.js';
import { logger } from './log.js';
import type { placeChecker } from './placeCheck.js';
import { distanceKm } from './placeMatch.js';
import { plain, townOf, wishesLeftOut, type Positions } from './tripChecks.js';
import { cleanText, dateOfDay, emptyDay, type Planner, type StopKind, type TripEvent, type TripItem, type TripPlan } from './tripPlan.js';
import { planMarkdown } from './tripPlanText.js';
import {
  checkStop, checkTasks, fitNights, readOutline, ROUTE_SCHEMA, STOPS_SCHEMA, type OutlineEntry, type PickKind, type RouteStop,
} from './tripRoute.js';
import type { TripInput } from './types.js';

export interface RouteTools {
  /** The conversation so far, with this at the end. */
  ask: (extra: string) => LLMMessage[];
  findTowns: (towns: string[]) => Promise<Positions>;
  checkPlaces: ReturnType<typeof placeChecker>;
  pins: CommunityPinsContext['pins'];
  currency: string;
  planner?: Planner;
  onEvent?: (event: TripEvent) => void;
}

const OUTLINE_TRIES = 3;
const MAX_TIPS = 4;
/** An airport town can be this far from the town they said. */
const SAME_AREA_KM = 40;
/** What an answer takes, with room to spare. */
const TOKENS_PER_STOP = 1300;
const MAX_TOKENS = 24_000;

const same = (a: string, b: string) => plain(a).toLowerCase() === plain(b).toLowerCase();
/** False only when we know better: a town nobody can place proves nothing, and "Mexico" is not a town. */
function isAt(at: Positions, town: string, wanted: string): boolean {
  const [p, q] = [at.get(town), at.get(townOf(wanted))];
  return !wanted.includes(',') || same(town, townOf(wanted)) || !p || !q || distanceKm(p, q) <= SAME_AREA_KM;
}

function outlineProblems(outline: OutlineEntry[], input: TripInput, nights: number, at: Positions): string[] {
  if (outline.length === 0) return ['the outline is empty'];
  const sum = outline.reduce((n, o) => n + o.nights, 0);
  return [
    ...(sum !== nights ? [`the nights add up to ${sum}, but the trip has ${nights}`] : []),
    ...outline.filter((o) => o.nights < 1).map((o) => `${o.town} has no night: make it a day trip, or stay there`),
    ...(isAt(at, outline[0].town, input.arrival.location) ? [] : [`the first stop must be ${townOf(input.arrival.location)}, where the traveler arrives`]),
    ...(isAt(at, outline[outline.length - 1].town, input.departure.location) ? [] : [`the last stop must be ${townOf(input.departure.location)}, where the traveler departs`]),
  ];
}

const CHECKED_AS: Partial<Record<PickKind, StopKind>> = { museum: 'sight', landmark: 'sight', church: 'sight', market: 'sight', nightlife: 'nightlife' };

/** Fixes the wording, links nook pins and puts them first, and drops places that don't seem to exist or came before. */
async function finish(stop: RouteStop, used: Set<string>, tools: RouteTools, at: Positions): Promise<RouteStop> {
  const fix = (s: string) => fixItineraryStyle(s).text;
  const pinOf = (name: string) => tools.pins.find((p) => same(p.name.trim(), name))?.id;
  const isReal = async (item: TripItem) =>
    (await tools.checkPlaces({ day: 1, date: '', title: '', items: [item] }, at)).problems.length === 0;
  const isNew = (name: string) => {
    const key = plain(name).toLowerCase();
    return !used.has(key) && Boolean(used.add(key));
  };
  const keep = async <T extends { name: string }>(places: T[], asItem: (p: T) => TripItem | undefined): Promise<T[]> => {
    const real = await Promise.all(places.map((p) => { const item = asItem(p); return item ? isReal(item) : true; }));
    return places.filter((p, i) => real[i] && isNew(p.name)).map((p) => ({ ...p, pinId: pinOf(p.name) }));
  };
  const picks = await keep(stop.picks, (p) => {
    const kind = CHECKED_AS[p.kind];
    return kind && { type: 'stop', time: '10:00', name: p.name, town: p.town, kind, why: '' };
  });
  const food = await keep(stop.food, (f) => ({ type: 'meal', time: '12:00', meal: 'lunch', town: stop.town, pick: { name: f.name, why: '' } }));
  const pinsFirst = (a: { pinId?: string }, b: { pinId?: string }) => Number(Boolean(b.pinId)) - Number(Boolean(a.pinId));
  return {
    ...stop,
    short: fix(stop.short), intro: fix(stop.intro), rideNote: stop.rideNote && fix(stop.rideNote),
    best: stop.best && { title: fix(stop.best.title), why: fix(stop.best.why) },
    picks: picks.map((p) => ({ ...p, why: fix(p.why) })).sort(pinsFirst),
    food: food.map((f) => ({ ...f, why: fix(f.why) })).sort(pinsFirst),
  };
}

export async function planRoute(input: TripInput, tools: RouteTools): Promise<{ plan: TripPlan; markdown: string; retried: boolean }> {
  const { ask, planner, currency, onEvent } = tools;
  const total = tripDays(input);
  const nights = total - 1;
  const fixed = (v: unknown, max?: number) => fixItineraryStyle(cleanText(v, max)).text;
  const plan: TripPlan = {
    version: 1, planner, title: '', summary: '', currency, tips: [],
    days: Array.from({ length: total }, (_, i) => emptyDay(i + 1, dateOfDay(input.arrival.date, i + 1))),
    route: { stops: [], book: [] },
  };
  const route = plan.route!;
  const maxTokens = Math.min(MAX_TOKENS, 3000 + Math.ceil(total / 2) * TOKENS_PER_STOP);
  const used = new Set<string>();
  let outline: OutlineEntry[] = [];
  let at: Positions = new Map();
  let retried = false;

  const start = (head: Record<string, unknown>) => {
    plan.title = fixed(head.title, 120) || input.arrival.location;
    plan.summary = fixed(head.summary, 400);
    onEvent?.({ type: 'start', title: plan.title, summary: plan.summary, currency, planner, stops: outline.length });
    plan.days.forEach((day) => onEvent?.({ type: 'day', day }));
  };
  /** Adds the next stop, or says that this isn't one we can show. */
  const take = async (raw: unknown): Promise<boolean> => {
    const { town, nights: stay } = outline[route.stops.length];
    const stop = checkStop(raw, town, stay);
    if (!stop) return false;
    const done = await finish(stop, used, tools, at);
    if (done.picks.length === 0) return false;
    route.stops.push(done);
    onEvent?.({ type: 'stop', stop: done });
    return true;
  };

  let complaint = '';
  let whole: Record<string, unknown> = {};
  /** Stops that arrived after one that didn't. */
  const later = new Map<number, unknown>();
  for (let n = 1; n <= OUTLINE_TRIES; n++) {
    const stream = createDayStream();
    const entries: unknown[] = [];
    let index = 0;
    let again = false;
    /** The outline is complete once the first stop, or the end, is there. */
    const settle = async () => {
      outline = readOutline(entries);
      at = await tools.findTowns(outline.map((o) => o.town));
      const problems = outlineProblems(outline, input, nights, at);
      if (problems.length === 0) return true;
      logger.warn({ problems, n }, 'ROUTE: The outline does not work');
      if (n < OUTLINE_TRIES) {
        complaint = ['', '**🔁 START OVER.** Your last outline did not work. Fix this and keep the rest:', ...problems.map((p) => `- ${p}`), JSON.stringify(outline)].join('\n');
        retried = again = true;
        return false;
      }
      outline = fitNights(outline, nights);
      return outline.length > 0;
    };
    for await (const delta of streamCompletion(ask(complaint), { maxTokens, temperature: 0.7, schema: ROUTE_SCHEMA, planner })) {
      for (const raw of stream.push(delta) as Record<string, unknown>[]) {
        if ('nights' in raw) { entries.push(raw); continue; }
        // What to book comes with the whole answer.
        if (!('picks' in raw)) continue;
        if (index === 0) {
          if (!(await settle())) break;
          start(stream.head());
        }
        if (index < outline.length && (index !== route.stops.length || !(await take(raw)))) later.set(index, raw);
        index++;
      }
      if (again) break;
    }
    if (again) continue;
    if (index === 0) throw new Error('The planner could not write this route. Try again.');
    whole = stream.whole();
    break;
  }

  // Cut off, or a stop we couldn't read.
  if (route.stops.length < outline.length) {
    retried = true;
    const missing = outline.map((o, i) => ({ ...o, i })).filter(({ i }) => i >= route.stops.length && (!later.get(i) || !checkStop(later.get(i), 'x', 1) || i === route.stops.length));
    logger.warn({ missing: missing.map((o) => o.town) }, 'ROUTE: Asking for stops again');
    const prompt = [
      '', '**🔁 WRITE ONLY THE STOPS THAT ARE MISSING. This overrides the request above.**',
      `- The route is fixed: ${outline.map((o) => `${o.town} (${o.nights})`).join(' → ')}.`,
      `- \`stops\` holds exactly ${missing.length}, in this order: ${missing.map((o) => o.town).join(', ')}.`,
      ...(used.size > 0 ? [`- These places are in other stops already: ${[...used].join('; ')}`] : []),
    ].join('\n');
    const stream = createDayStream();
    const found: unknown[] = [];
    for await (const delta of streamCompletion(ask(prompt), { maxTokens: 2000 + missing.length * TOKENS_PER_STOP, temperature: 0.7, schema: STOPS_SCHEMA, planner })) {
      found.push(...stream.push(delta));
    }
    missing.forEach(({ i }, n) => later.set(i, found[n]));
    while (route.stops.length < outline.length) {
      if (!(await take(later.get(route.stops.length)))) throw new Error('The planner could not write this route. Try again.');
    }
  }

  route.book = checkTasks(whole.book).map((t) => ({ ...t, what: fixItineraryStyle(t.what).text, why: fixItineraryStyle(t.why).text }));
  onEvent?.({ type: 'book', book: route.book });
  const texts = [JSON.stringify(route), plan.summary];
  const missed = [
    ...(input.stops ?? []).map(townOf).filter((s) => !route.stops.some((r) => same(r.town, s) || r.picks.some((p) => same(p.town, s)))),
    ...wishesLeftOut(input.desiredAttractions, texts),
  ].filter((m) => !plain(texts.join(' ')).toLowerCase().includes(plain(m).toLowerCase()));
  plan.tips = [
    ...missed.map((m) => `This route leaves out ${m}, which you asked for.`),
    ...(Array.isArray(whole.tips) ? whole.tips : []).map((t) => fixed(t)).filter(Boolean),
  ].slice(0, MAX_TIPS);
  onEvent?.({ type: 'tips', tips: plan.tips });
  logger.info({ stops: route.stops.map((s) => `${s.town} ${s.nights}`), retried }, 'ROUTE: Complete');
  return { plan, markdown: planMarkdown(plan), retried };
}
