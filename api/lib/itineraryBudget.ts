/**
 * Output size targets for the planner, shared by the generator and the evals.
 *
 * A day should read as about 1,800 characters of text and never more than
 * 2,400. The token budget leaves plenty of room above what a day takes as
 * JSON, because a cut-off day has to be asked for again.
 */
import { calculateNights } from './inputValidation.js';
import type { TripInput } from './types.js';

export const TARGET_CHARS_PER_DAY = 1800;
export const MAX_CHARS_PER_DAY = 2400;
/** Title, summary and Smart tips on top of the days. */
export const MAX_CHARS_OVERHEAD = 800;

export function tripDays(input: Pick<TripInput, 'arrival' | 'departure'>): number {
  return Math.max(1, calculateNights(input as TripInput) + 1);
}

export const maxTokensFor = (days: number) => Math.min(32000, Math.max(3000, 1000 + days * 1500));

export const computeMaxTokens = (input: Pick<TripInput, 'arrival' | 'departure'>) => maxTokensFor(tripDays(input));

export function maxItineraryChars(days: number): number {
  return MAX_CHARS_OVERHEAD + days * MAX_CHARS_PER_DAY;
}
