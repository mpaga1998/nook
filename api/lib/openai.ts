/**
 * Plans a trip: asks the model for the form in tripPlan.ts, checks each day as
 * it arrives, asks again for a day that isn't right, and writes the best
 * version as markdown.
 */

import { logger } from './log.js';
import { TripInput } from './types.js';
import { streamCompletion, type LLMMessage } from './llm.js';
import { validateTripInput } from './inputValidation.js';
import { computeMaxTokens, maxTokensFor, tripDays } from './itineraryBudget.js';
import { buildRoutePrompt, buildSystemPrompt, buildUserPrompt } from './prompts.js';
import type { TravelContext } from './travelContext.js';
import type { PlacesContext } from './placesContext.js';
import type { CommunityPinsContext } from './communityPins.js';
import type { WeatherContext } from './weatherContext.js';
import type { PracticalContext } from './practicalContext.js';
import type { BudgetContext } from './budgetContext.js';
import { fixItineraryStyle } from './itineraryStyle.js';
import { createDayStream } from './dayStream.js';
import { checkDay, cleanText, dateOfDay, DAY_SCHEMA, DAYS_SCHEMA, emptyDay, TRIP_SCHEMA, type MealChoice, type Planner, type TripDay, type TripEvent, type TripPlan } from './tripPlan.js';
import { dayMarkdown, introMarkdown, tipsMarkdown } from './tripPlanText.js';
import { checkOrder, isSerious, leaveInTime, missedStops, startState, townOf, townsIn, trimStays, wishesLeftOut, type Problem, type TripState } from './tripChecks.js';
import { placeChecker } from './placeCheck.js';
import { realDepartures, matchRides } from './tripRides.js';
import { townFinder } from './tripTowns.js';
import { planRoute } from './planRoute.js';
import { renderRegenerateDayBlock, REGENERATE_MAX_TOKENS, type RegenerateDayRequest } from './regenerateDay.js';

export interface GenerationResult {
  plan: TripPlan;
  markdown: string;
  /** Days that had to be asked for again. */
  retriedDays: number[];
  /** Days that never came back in a form we can show. */
  failedDays: number[];
  /** What is still wrong with the days we do show. */
  unsolved: { day: number; problem: string }[];
}

const TRIES_PER_DAY = 2;
/** A trip that comes back mostly broken isn't worth repairing day by day. */
const TRIES_PER_TRIP = 6;
const MAX_TIPS = 4;

/** Fix banned words and short month names in everything but the names of places. */
function fixStyle(day: TripDay): TripDay {
  const fix = (s: string) => fixItineraryStyle(s).text;
  const maybe = (s: string | undefined) => (s === undefined ? undefined : fix(s));
  const choice = (c: MealChoice): MealChoice => ({ ...c, why: fix(c.why) });
  return {
    ...day,
    title: fix(day.title),
    warning: maybe(day.warning),
    items: day.items.map((i) => {
      if (i.type === 'stop') return { ...i, why: fix(i.why), lead: maybe(i.lead) };
      if (i.type === 'meal') return { ...i, pick: choice(i.pick), second: i.second && choice(i.second) };
      if (i.type === 'transport') return { ...i, note: maybe(i.note) };
      return i;
    }),
  };
}

/** Link stops and meals to the nook pin they were taken from. */
function markPins(day: TripDay, pins: CommunityPinsContext['pins']): TripDay {
  const idOf = (name: string) => pins.find((p) => p.name.trim().toLowerCase() === name.toLowerCase())?.id;
  const choice = (c: MealChoice): MealChoice => ({ ...c, pinId: idOf(c.name) });
  return {
    ...day,
    items: day.items.map((i) => {
      if (i.type === 'stop') return { ...i, pinId: idOf(i.name) };
      if (i.type === 'meal') return { ...i, pick: choice(i.pick), second: i.second && choice(i.second) };
      return i;
    }),
  };
}

/** A version of a day, and what is wrong with it. Without a `day` it can't be shown at all. */
interface Version { day?: TripDay; problems: Problem[]; after?: TripState }

/** One serious problem outweighs any number of minor ones. */
const weight = ({ problems }: Version) => problems.reduce((sum, p) => sum + (isSerious(p) ? 100 : 1), 0);
const isBetter = (a: Version, b: Version) => (a.day && b.day ? weight(a) < weight(b) : Boolean(a.day));

/** The days of one stop of a route, planned on their own. */
export interface Stretch {
  from: number;
  to: number;
  town: string;
  /** Town where the day before ends. */
  startsIn?: string;
  /** What the route recommends there. */
  picks: string[];
  /** Places that belong to the other stops. */
  otherPlaces: string[];
}

function stretchPrompt({ from, to, town, startsIn, picks, otherPlaces }: Stretch, total: number): string {
  return [
    '',
    `**🔁 WRITE ${from === to ? `DAY ${from}` : `DAYS ${from} TO ${to}`} ONLY. THIS OVERRIDES THE REQUEST ABOVE:**`,
    `- The trip is a route, and these are the days of its stop in ${town}. \`days\` holds only ${to - from + 1 === 1 ? 'this one' : `these ${to - from + 1}`}, with \`day\` from ${from}. Follow every other rule.`,
    ...(startsIn ? [`- Day ${from} starts in ${startsIn}, with the journey to ${town}.`] : []),
    `- They sleep in ${town} every night${to === total ? ', and the last day ends with the departure' : `, also on day ${to}`}. Day trips come back there.`,
    `- The traveler has seen these recommendations for ${town}. Build the days from them, under the same names, and leave out what doesn't fit: ${picks.join('; ')}`,
    ...(otherPlaces.length > 0 ? [`- These places belong to other stops. Do not use them: ${otherPlaces.join('; ')}`] : []),
    '- `dontMiss` is false everywhere.',
  ].join('\n');
}

/** Asks again for one day that was missing or wrong. */
function repairPrompt(day: number, { day: found, problems }: Version, state: TripState, endsIn?: string, keep: string[] = []): string {
  const used = [...state.used.values()].map((u) => u.name);
  return [
    '',
    `**🔁 WRITE DAY ${day} ONLY — THIS OVERRIDES THE REQUEST ABOVE:**`,
    `- \`days\` holds exactly one day, with \`day\`: ${day}. Follow every other rule.`,
    ...(state.here ? [`- The traveler starts this day in ${state.here}${state.freeAt > 0 ? `, where they arrive ${Math.round(state.freeAt)} minutes after midnight` : ''}.`] : []),
    ...(endsIn ? [`- They end it in ${endsIn}: the next day starts there.`] : []),
    ...(used.length > 0 ? [`- These places are already on other days. Do not visit a sight again, and prefer other places for lunch and dinner: ${used.join('; ')}`] : []),
    ...(keep.length > 0 ? [`- The traveler picked these themselves. Keep them in the day, under the same name: ${keep.join('; ')}`] : []),
    `- ${found ? 'This version of the day does not work. Fix every problem and keep the rest' : 'The first version of this day could not be used'}:`,
    ...[...problems].sort((a, b) => Number(b.minor !== true) - Number(a.minor !== true)).slice(0, 8).map((p) => `  - ${p.fix}`),
    ...(found ? ['', JSON.stringify({ title: found.title, sleepIn: found.sleepIn, items: found.items })] : []),
  ].join('\n');
}

/** What we couldn't fix, told to the traveler on the day itself. */
function withDoubts(day: TripDay, problems: Problem[]): TripDay {
  const doubts = [...new Set(problems.flatMap((p) => p.say ?? []))].filter((d) => !day.warning?.includes(d)).slice(0, 2);
  return doubts.length > 0 ? { ...day, warning: [day.warning, ...doubts].filter(Boolean).join(' ') } : day;
}

/**
 * `options.onToken` gets the markdown piece by piece, one day at a time, and
 * the full text comes back when the trip is complete.
 *
 * `options.firstName` is used for prompt personalization. It MUST be fetched server-side
 * from the verified user's profile by the caller (see api/itinerary.ts). Do NOT accept a
 * first name from the request body — it would let users impersonate others in the output.
 */
export async function generateItinerary(
  input: TripInput,
  options: {
    firstName?: string;
    onToken?: (delta: string) => void;
    /** The same pieces as data. */
    onEvent?: (event: TripEvent) => void;
    travelContext?: TravelContext;
    placesContext?: PlacesContext;
    communityPinsContext?: CommunityPinsContext;
    weatherContext?: WeatherContext;
    practicalContext?: PracticalContext;
    budgetContext?: BudgetContext;
    /** Rewrite only this day; the output is a single `## Day N` section. */
    regenerateDay?: RegenerateDayRequest;
    /** Write only the days of one stop. */
    stretch?: Stretch;
    /** Without one, the model set in the environment writes the trip. */
    planner?: Planner;
  } = {}
): Promise<GenerationResult> {
  logger.info({ location: input.arrival.location }, 'OPENAI: Generating itinerary');

  // STEP 1: Validate input
  const validationErrors = validateTripInput(input);
  if (validationErrors.length > 0) {
    logger.error({ validationErrors }, 'OPENAI: Input validation failed');
    throw new Error(
      `Input validation failed: ${validationErrors.map((e) => `${e.field}: ${e.message}`).join('; ')}`
    );
  }

  const firstName = options.firstName;
  logger.info({ firstName: firstName || 'traveler' }, 'OPENAI: Input validated');

  // STEP 2: Ask for the trip. Provider and fallback: see llm.ts.
  const only = options.regenerateDay?.day;
  const { stretch } = options;
  const part = only !== undefined || stretch !== undefined;
  const total = tripDays(input);
  const currency = options.travelContext?.currency ?? 'EUR';
  const userPrompt = buildUserPrompt(
    input,
    firstName,
    options.travelContext,
    options.placesContext,
    options.communityPinsContext,
    options.weatherContext,
    options.practicalContext,
    options.budgetContext,
    await realDepartures(input, options.placesContext?.geocodedCoords),
  );
  const ask = (extra: string): LLMMessage[] => [
    { role: 'system', content: input.shape === 'route' ? buildRoutePrompt() : buildSystemPrompt() },
    { role: 'user', content: userPrompt + extra },
  ];

  const { planner } = options;
  const plan: TripPlan = { version: 1, planner, title: '', summary: '', currency, days: [], tips: [] };
  const retriedDays: number[] = [];
  const failedDays: number[] = [];
  const unsolved: GenerationResult['unsolved'] = [];
  const findTowns = townFinder(input, options.placesContext?.geocodedCoords);
  const checkPlaces = placeChecker(input, { pins: options.communityPinsContext, places: options.placesContext });
  if (input.shape === 'route') {
    const { plan: route, markdown: text, retried } = await planRoute(input, {
      ask, findTowns, checkPlaces, currency, planner, pins: options.communityPinsContext?.pins ?? [], onEvent: options.onEvent,
    });
    return { plan: route, markdown: text, retriedDays: retried ? [1] : [], failedDays: [], unsolved: [] };
  }
  const around = options.regenerateDay ?? stretch;
  let state = (only ?? stretch?.from ?? 1) === 1
    ? startState(townOf(input.arrival.location), around?.otherPlaces)
    : startState(around?.startsIn, around?.otherPlaces);
  let tries = 0;
  let markdown = '';
  let next = only ?? stretch?.from ?? 1;
  const end = only ?? stretch?.to ?? total;
  /** Where a day has to end, when the days after it are fixed already. */
  const endOf = (day: number) => options.regenerateDay?.endsIn ?? (stretch && day === end && day !== total ? stretch.town : undefined);
  const emit = (text: string) => {
    const piece = markdown ? `\n${text}` : text;
    markdown += piece;
    options.onToken?.(piece);
  };
  const intro = (head: Record<string, unknown>) => {
    if (part || plan.title) return;
    plan.title = fixItineraryStyle(cleanText(head.title, 120)).text || input.arrival.location;
    plan.summary = fixItineraryStyle(cleanText(head.summary, 400)).text;
    options.onEvent?.({ type: 'start', title: plan.title, summary: plan.summary, currency, planner });
    emit(introMarkdown(plan.title, plan.summary, input.arrival.date, input.departure.date));
  };
  const add = (day: TripDay) => {
    plan.days.push(day);
    options.onEvent?.({ type: 'day', day });
    emit(dayMarkdown(day, currency));
  };
  const keep = (checked: TripDay) => {
    const day = markPins(fixStyle(checked), options.communityPinsContext?.pins ?? []);
    // One don't-miss per trip: the first one stands.
    let taken = stretch !== undefined || plan.days.some((d) => d.items.some((i) => i.type === 'stop' && i.dontMiss));
    for (const i of day.items) {
      if (i.type !== 'stop' || !i.dontMiss) continue;
      if (taken) delete i.dontMiss;
      taken = true;
    }
    add(day);
  };

  const check = async (raw: unknown, day: number): Promise<Version> => {
    const checked = checkDay(raw, day, dateOfDay(input.arrival.date, day));
    if ('problems' in checked) return { problems: checked.problems.map((fix) => ({ fix })) };
    const at = await findTowns(townsIn(checked.day));
    const rides = await matchRides(checked.day, at);
    const trimmed = trimStays(day === total ? leaveInTime(rides.day, input) : rides.day);
    const real = await checkPlaces(trimmed, at);
    const order = checkOrder(real.day, state, input, at, { lastDay: total, endsIn: endOf(day) });
    return { day: real.day, after: order.after, problems: [...rides.problems, ...order.problems, ...real.problems] };
  };

  /** Settle day `next`: ask again while something is wrong with it, and keep the best version. */
  const settle = async (raw: unknown) => {
    const day = next++;
    let best = await check(raw, day);
    // Later days are written already, and start where this one was meant to end.
    const endsIn = day === total ? undefined : endOf(day) ?? best.day?.sleepIn;
    for (let n = 0; n < TRIES_PER_DAY && best.problems.some(isSerious) && tries < TRIES_PER_TRIP; n++) {
      logger.warn({ day, problems: best.problems.map((p) => p.fix) }, 'OPENAI: Asking for a day again');
      tries++;
      if (!retriedDays.includes(day)) retriedDays.push(day);
      const again = createDayStream();
      const rewrite = options.regenerateDay;
      const extra = rewrite && !rewrite.fix ? renderRegenerateDayBlock(rewrite) : '';
      const found: unknown[] = [];
      try {
        const prompt = ask(extra + repairPrompt(day, best, state, endsIn, rewrite?.keep));
        for await (const delta of streamCompletion(prompt, { maxTokens: REGENERATE_MAX_TOKENS, temperature: 0.7, schema: DAY_SCHEMA, planner })) {
          found.push(...again.push(delta));
        }
        const version = await check(found[0], day);
        if (isBetter(version, best)) best = version;
      } catch (error) {
        logger.warn({ day, err: error instanceof Error ? error.message : error }, 'OPENAI: Another try failed');
      }
    }
    if (best.day) {
      state = best.after ?? state;
      unsolved.push(...best.problems.filter(isSerious).map((p) => ({ day, problem: p.fix })));
      keep(withDoubts(best.day, best.problems));
    } else {
      logger.error({ day, problems: best.problems }, 'OPENAI: Day still wrong');
      failedDays.push(day);
      // Where they are after a day we don't have is anyone's guess.
      state = { ...state, here: undefined, freeAt: 0 };
      if (only === undefined) add(emptyDay(day, dateOfDay(input.arrival.date, day)));
    }
  };

  try {
    if (options.regenerateDay?.fix) await settle(options.regenerateDay.fix);
    const stream = createDayStream();
    const messages = ask(options.regenerateDay ? renderRegenerateDayBlock(options.regenerateDay) : stretch ? stretchPrompt(stretch, total) : '');
    const maxTokens = only !== undefined ? REGENERATE_MAX_TOKENS : stretch ? maxTokensFor(end - next + 1) : computeMaxTokens(input);
    const schema = only !== undefined ? DAY_SCHEMA : stretch ? DAYS_SCHEMA : TRIP_SCHEMA;
    if (next <= end) for await (const delta of streamCompletion(messages, { maxTokens, temperature: 0.7, schema, planner })) {
      for (const raw of stream.push(delta)) {
        intro(stream.head());
        const number = (raw as { day?: unknown }).day;
        // A day sent twice, or past the end of the trip.
        if (next > end || (only === undefined && typeof number === 'number' && number < next)) continue;
        // The model skipped some: they are asked for on their own.
        while (only === undefined && typeof number === 'number' && next < number && next <= end) await settle(undefined);
        if (next <= end) await settle(raw);
      }
    }
    if (plan.days.length === 0 && failedDays.length === 0) throw new Error('No content received from LLM');
    // Cut off, or fewer days than asked for.
    while (next <= end) await settle(undefined);
    if (plan.days.every((d) => d.items.length === 0)) {
      throw new Error(`The planner could not write ${stretch ? 'these days' : only === undefined ? 'this trip' : 'a new day'}. Try again.`);
    }

    if (!part) {
      const { tips } = stream.whole();
      plan.tips = (Array.isArray(tips) ? tips : [])
        .map((t) => fixItineraryStyle(cleanText(t)).text)
        .filter(Boolean);
      const missed = failedDays.length > 0 ? [] : [
        ...missedStops(input, state, await findTowns([])),
        ...wishesLeftOut(input.desiredAttractions, plan.days.flatMap((d) => d.items.map((i) => JSON.stringify(i)))),
      ];
      plan.tips = [...missed.map((stop) => `This plan leaves out ${stop}, which you asked for.`), ...plan.tips].slice(0, MAX_TIPS);
      options.onEvent?.({ type: 'tips', tips: plan.tips });
      if (plan.tips.length > 0) emit(tipsMarkdown(plan.tips));
    }

    logger.info({ days: plan.days.length, retriedDays, failedDays, unsolved }, 'OPENAI: Itinerary complete');
    return { plan, markdown, retriedDays, failedDays, unsolved };
  } catch (error) {
    logger.error({ err: error instanceof Error ? error.message : error }, 'OPENAI: Itinerary generation failed');
    throw error;
  }
}
