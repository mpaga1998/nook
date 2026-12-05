/**
 * Output size targets for the planner, shared by the generator and the evals.
 *
 * The prompt's LENGTH BUDGET asks for about 1,800 characters per day and
 * never more than 2,400. A day is roughly 700 tokens once venue links are
 * counted; the token budget below leaves about 2x headroom, because a cut-off
 * itinerary costs the full price and is useless.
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

export function computeMaxTokens(input: Pick<TripInput, 'arrival' | 'departure'>): number {
  const estimated = 1000 + tripDays(input) * 1500;
  return Math.min(16000, Math.max(3000, estimated));
}

export function maxItineraryChars(days: number): number {
  return MAX_CHARS_OVERHEAD + days * MAX_CHARS_PER_DAY;
}
