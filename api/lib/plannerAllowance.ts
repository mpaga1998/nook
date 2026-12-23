/**
 * Which planner a trip gets, and how many trips someone has left. The counting
 * is in the database (migration 20261223120000_planner_tiers.sql).
 */

import { logger } from './log.js';
import { checkRateLimit } from './rateLimit.js';
import { initSupabase } from './supabaseServer.js';
import type { Planner } from './tripPlan.js';

export const PLANNER_LIMITS = {
  /** Everyone's first trips, once, on the Premium Planner. */
  first: 2,
  /** Then this many a month on the standard planner. */
  month: 5,
  /** Trips a month for a Premium member. */
  memberMonth: 30,
} as const;

/** Days rewritten on the Premium Planner in 30 days. After that the standard one does it. */
const PREMIUM_REWRITES = { member: 100, free: 10 } as const;
const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

/** What GET /api/itinerary tells the app. */
export interface PlannerAllowance {
  member: boolean;
  premiumLeft: number;
  standardLeft: number;
  /** The planner the next trip gets, or null when there are no trips left. */
  next: Planner | null;
  /** YYYY-MM-DD */
  resetsOn: string;
}

const limitArgs = (userId: string) => ({
  p_user: userId, p_first: PLANNER_LIMITS.first, p_month: PLANNER_LIMITS.month, p_member_month: PLANNER_LIMITS.memberMonth,
});

/** The first day of next month, in UTC like the count. */
export function resetsOn(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

/** Null when it can't be read. */
export async function getAllowance(userId: string): Promise<PlannerAllowance | null> {
  try {
    const { data, error } = await initSupabase().rpc('planner_allowance', limitArgs(userId)).single();
    if (error) throw new Error(error.message);
    const { member, premium_left: premiumLeft, standard_left: standardLeft } = data;
    return {
      member, premiumLeft, standardLeft, resetsOn: resetsOn(),
      next: premiumLeft > 0 ? 'premium' : standardLeft > 0 ? 'standard' : null,
    };
  } catch (e) {
    logger.warn({ err: e instanceof Error ? e.message : e }, 'PLANNER: Allowance could not be read');
    return null;
  }
}

export type Claim = { planner: Planner; trip: string | null } | { planner: null };

/**
 * Count one trip and say which planner writes it. When the count can't be
 * reached, the trip goes ahead on the cheaper planner.
 */
export async function claimTrip(userId: string): Promise<Claim> {
  try {
    const { data, error } = await initSupabase().rpc('claim_planner_trip', limitArgs(userId)).single();
    if (error) throw new Error(error.message);
    if (!data.trip) return { planner: null };
    return { planner: data.planner === 'premium' ? 'premium' : 'standard', trip: data.trip };
  } catch (e) {
    logger.warn({ err: e instanceof Error ? e.message : e }, 'PLANNER: Trip could not be counted, using the standard planner');
    return { planner: 'standard', trip: null };
  }
}

/** Give a trip back that was never written. */
export async function returnTrip(claim: Claim): Promise<void> {
  if (!claim.planner || !claim.trip) return;
  try {
    const { error } = await initSupabase().from('planner_trips').delete().eq('id', claim.trip);
    if (error) throw new Error(error.message);
  } catch (e) {
    logger.warn({ err: e instanceof Error ? e.message : e }, 'PLANNER: Trip could not be given back');
  }
}

/**
 * The planner for rewriting a day: the one that wrote the trip. The app says
 * which that was, so someone who isn't a member must have had a Premium trip.
 */
export async function plannerForRewrite(userId: string, wrote: Planner | undefined): Promise<Planner> {
  const allowance = await getAllowance(userId);
  if (!allowance) return 'standard';
  const hadPremium = allowance.member || allowance.premiumLeft < PLANNER_LIMITS.first;
  if (!hadPremium || (!allowance.member && wrote !== 'premium')) return 'standard';
  const { ok } = await checkRateLimit(userId, {
    bucket: 'premium_rewrite', limit: PREMIUM_REWRITES[allowance.member ? 'member' : 'free'], windowMs: THIRTY_DAYS,
  });
  return ok ? 'premium' : 'standard';
}

/** Shown when there are no trips left this month. */
export function noTripsLeft(): string {
  const date = new Date(`${resetsOn()}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  return `You've planned all your trips for this month. You can plan new ones from ${date}.`;
}
