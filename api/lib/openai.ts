/**
 * Plans a trip: asks the model for the form in tripPlan.ts, checks each day as
 * it arrives, asks once more for a day that isn't right, and writes the good
 * ones as markdown.
 */

import { logger } from './log.js';
import { TripInput } from './types.js';
import { streamCompletion, type LLMMessage } from './llm.js';
import { validateTripInput } from './inputValidation.js';
import { computeMaxTokens, tripDays } from './itineraryBudget.js';
import { buildSystemPrompt, buildUserPrompt } from './prompts.js';
import type { TravelContext } from './travelContext.js';
import type { PlacesContext } from './placesContext.js';
import type { CommunityPinsContext } from './communityPins.js';
import type { WeatherContext } from './weatherContext.js';
import type { PracticalContext } from './practicalContext.js';
import type { BudgetContext } from './budgetContext.js';
import { fixItineraryStyle } from './itineraryStyle.js';
import { createDayStream } from './dayStream.js';
import { checkDay, cleanText, dateOfDay, DAY_SCHEMA, emptyDay, placesOf, TRIP_SCHEMA, type MealChoice, type TripDay, type TripEvent, type TripPlan } from './tripPlan.js';
import { dayMarkdown, introMarkdown, tipsMarkdown } from './tripPlanText.js';
import { renderRegenerateDayBlock, REGENERATE_MAX_TOKENS, type RegenerateDayRequest } from './regenerateDay.js';

export interface GenerationResult {
  plan: TripPlan;
  markdown: string;
  /** Days that had to be asked for a second time. */
  retriedDays: number[];
  /** Days that were still wrong after that. */
  failedDays: number[];
}

/** A trip that comes back mostly broken isn't worth repairing day by day. */
const MAX_RETRIES = 3;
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

/** Asks again for one day that was missing or wrong. */
function repairPrompt(day: number, problems: string[], done: TripDay[]): string {
  const used = done.flatMap(placesOf);
  const last = done.find((d) => d.day === day - 1);
  return [
    '',
    `**🔁 WRITE DAY ${day} ONLY — THIS OVERRIDES THE MISSION ABOVE:**`,
    `- \`days\` holds exactly one day, with \`day\`: ${day}. Follow every other rule.`,
    `- The first version of this day could not be used: ${problems.slice(0, 5).join('; ')}`,
    ...(last?.sleepIn ? [`- The traveler wakes up in ${last.sleepIn}.`] : []),
    ...(used.length > 0 ? [`- These places are already on other days. Do not use them again: ${used.join('; ')}`] : []),
  ].join('\n');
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
  );
  const ask = (extra: string): LLMMessage[] => [
    { role: 'system', content: buildSystemPrompt() },
    { role: 'user', content: userPrompt + extra },
  ];

  const plan: TripPlan = { version: 1, title: '', summary: '', currency, days: [], tips: [] };
  const retriedDays: number[] = [];
  const failedDays: number[] = [];
  let markdown = '';
  let next = only ?? 1;
  const end = only ?? total;
  const emit = (text: string) => {
    const piece = markdown ? `\n${text}` : text;
    markdown += piece;
    options.onToken?.(piece);
  };
  const intro = (head: Record<string, unknown>) => {
    if (only !== undefined || plan.title) return;
    plan.title = fixItineraryStyle(cleanText(head.title, 120)).text || input.arrival.location;
    plan.summary = fixItineraryStyle(cleanText(head.summary, 400)).text;
    options.onEvent?.({ type: 'start', title: plan.title, summary: plan.summary, currency });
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
    let taken = plan.days.some((d) => d.items.some((i) => i.type === 'stop' && i.dontMiss));
    for (const i of day.items) {
      if (i.type !== 'stop' || !i.dontMiss) continue;
      if (taken) delete i.dontMiss;
      taken = true;
    }
    add(day);
  };

  /** Settle day `next`: keep it if it is right, otherwise ask for it once more. */
  const settle = async (raw: unknown) => {
    const day = next++;
    const date = dateOfDay(input.arrival.date, day);
    let result = checkDay(raw, day, date);
    if ('problems' in result && retriedDays.length < MAX_RETRIES) {
      logger.warn({ day, problems: result.problems }, 'OPENAI: Asking for a day again');
      retriedDays.push(day);
      const again = createDayStream();
      const extra = options.regenerateDay ? renderRegenerateDayBlock(options.regenerateDay) : '';
      const found: unknown[] = [];
      try {
        const prompt = ask(extra + repairPrompt(day, result.problems, plan.days));
        for await (const delta of streamCompletion(prompt, { maxTokens: REGENERATE_MAX_TOKENS, temperature: 0.7, schema: DAY_SCHEMA })) {
          found.push(...again.push(delta));
        }
        result = checkDay(found[0], day, date);
      } catch (error) {
        logger.warn({ day, err: error instanceof Error ? error.message : error }, 'OPENAI: Second try failed');
      }
    }
    if ('day' in result) {
      keep(result.day);
    } else {
      logger.error({ day, problems: result.problems }, 'OPENAI: Day still wrong');
      failedDays.push(day);
      if (only === undefined) add(emptyDay(day, date));
    }
  };

  try {
    const stream = createDayStream();
    const messages = ask(options.regenerateDay ? renderRegenerateDayBlock(options.regenerateDay) : '');
    const maxTokens = only === undefined ? computeMaxTokens(input) : REGENERATE_MAX_TOKENS;
    const schema = only === undefined ? TRIP_SCHEMA : DAY_SCHEMA;
    for await (const delta of streamCompletion(messages, { maxTokens, temperature: 0.7, schema })) {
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
      throw new Error(only === undefined ? 'The planner could not write this trip. Try again.' : 'The planner could not write a new day. Try again.');
    }

    if (only === undefined) {
      const { tips } = stream.whole();
      plan.tips = (Array.isArray(tips) ? tips : [])
        .map((t) => fixItineraryStyle(cleanText(t)).text)
        .filter(Boolean)
        .slice(0, MAX_TIPS);
      options.onEvent?.({ type: 'tips', tips: plan.tips });
      if (plan.tips.length > 0) emit(tipsMarkdown(plan.tips));
    }

    logger.info({ days: plan.days.length, retriedDays, failedDays }, 'OPENAI: Itinerary complete');
    return { plan, markdown, retriedDays, failedDays };
  } catch (error) {
    logger.error({ err: error instanceof Error ? error.message : error }, 'OPENAI: Itinerary generation failed');
    throw error;
  }
}
