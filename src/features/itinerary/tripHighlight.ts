import type { StopItem, TripPlan } from '../../../api/lib/tripPlan';

/** The one place not to miss, and the day it is on. */
export function highlightOf(plan: TripPlan): { item: StopItem; day: number } | null {
  for (const day of plan.days) {
    for (const item of day.items) if (item.type === 'stop' && item.dontMiss) return { item, day: day.day };
  }
  return null;
}

export const hasTips = (plan: TripPlan): boolean => plan.tips.length > 0 || highlightOf(plan) !== null;
