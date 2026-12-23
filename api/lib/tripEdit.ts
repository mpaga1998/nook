/**
 * Changes a traveler makes to their own planned day: another place, another
 * time, or one thing less. Then the checks of tripChecks.ts say what no longer
 * fits. Items that didn't change stay the same objects, so the app can tell
 * which ones did.
 */
import { checkOrder, startState, timeline, townOf, type Positions } from './tripChecks.js';
import type { HopItem, MealChoice, MealItem, MealKind, StopItem, StopKind, TripDay, TripItem, TripPlan } from './tripPlan.js';
import type { TripInput } from './types.js';

export type Movable = StopItem | MealItem;
export interface NewPlace extends MealChoice {
  /** Only for a stop. */
  kind?: StopKind;
}

/** A question for other places at one moment of a day. */
export interface SwapRequest {
  trip: TripInput;
  town: string;
  date: string;
  time: string;
  /** What to replace. */
  name: string;
  meal?: MealKind;
  kind?: StopKind;
  /** What comes right before and after it. */
  near: string[];
  /** Places that are in the trip already, or were offered already. */
  used: string[];
  currency: string;
  wish?: string;
}

export interface SwapOptions { pins: NewPlace[]; ideas: NewPlace[] }

/** A train won't leave when the traveler would like it to. */
export const canMove = (item: TripItem): item is Movable => item.type === 'stop' || item.type === 'meal';
/** A station or airport follows from the ride, so there is nothing to choose. */
export const canSwap = (item: TripItem): item is Movable => canMove(item) && !(item.type === 'stop' && item.kind === 'hub');
/** An empty day can't be shown, so the last thing in it stays. */
export const canRemove = (day: TripDay, item: TripItem) => item.type !== 'hop' && day.items.filter((i) => i.type !== 'hop').length > 1;

export const placeName = (item: Movable) => (item.type === 'meal' ? item.pick.name : item.name);

interface Group { at: number; hops: HopItem[]; item: Exclude<TripItem, HopItem> }

/** Each item with the hops that lead to it. */
const groupsOf = (day: TripDay): Group[] => {
  let from = 0;
  return timeline(day).map(({ item, at, index }) => {
    const hops = day.items.slice(from, index) as HopItem[];
    from = index + 1;
    return { at, hops, item };
  });
};
const withGroups = (day: TripDay, groups: Group[]): TripDay => ({ ...day, items: groups.flatMap((g) => [...g.hops, g.item]) });
const length = (hops: HopItem[]) => hops.reduce((sum, h) => sum + h.minutes, 0);

/** The way past a gap is at least as long as the longer of the two hops around it. */
function takeOut(groups: Group[], index: number): Group[] {
  const [gone, next] = [groups[index], groups[index + 1]];
  return groups.flatMap((g) => {
    if (g === gone) return [];
    return [g === next && length(gone.hops) > length(next.hops) ? { ...g, hops: gone.hops } : g];
  });
}

const indexOf = (groups: Group[], item: TripItem) => {
  const index = groups.findIndex((g) => g.item === item);
  if (index < 0) throw new Error('This is no longer in the day.');
  return index;
};

export function removeItem(day: TripDay, item: TripItem): TripDay {
  const groups = groupsOf(day);
  return withGroups(day, takeOut(groups, indexOf(groups, item)));
}

/** `time` as HH:MM. Before 05:00 means after midnight, on a day that goes on until the evening. */
export function moveItem(day: TripDay, item: Movable, time: string): { day: TripDay; item: Movable } {
  const groups = groupsOf(day);
  const index = indexOf(groups, item);
  const rest = takeOut(groups, index);
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const at = minutes < 5 * 60 && rest.some((g) => g.at >= 18 * 60) ? minutes + 24 * 60 : minutes;
  const moved: Group = { at, hops: groups[index].hops, item: { ...item, time } };
  const later = rest.findIndex((g) => g.at > at);
  const to = later < 0 ? rest.length : later;
  // In the same place in the day, the ways there and on are still the same.
  const next = to === index ? groups.map((g, i) => (i === index ? moved : g)) : [...rest.slice(0, to), moved, ...rest.slice(to)];
  return { day: withGroups(day, next), item: moved.item as Movable };
}

export function swapItem(day: TripDay, item: Movable, place: NewPlace): { day: TripDay; item: Movable } {
  const { name, why, price, pinId } = place;
  let next: Movable;
  if (item.type === 'meal') {
    // Taking the second choice keeps the first one as the alternative.
    const second = item.second?.name === name ? item.pick : item.second;
    next = { ...item, pick: { name, why, price, pinId }, second };
  } else {
    const { type, time, town, minutes } = item;
    next = { type, time, town, minutes, name, why, price, pinId, kind: place.kind ?? (item.kind === 'rest' ? 'sight' : item.kind), ...(item.kind === 'stay' && { lead: item.lead }) };
  }
  return { day: { ...day, items: day.items.map((i) => (i === item ? next : i)) }, item: next };
}

/** The trip with one day changed. */
export const putDay = (plan: TripPlan, day: TripDay): TripPlan => ({ ...plan, days: plan.days.map((d) => (d.day === day.day ? day : d)) });

/** Names of every place in the trip, except on one day. */
export const placesOf = (plan: TripPlan, except?: number): string[] => [...new Set(plan.days.flatMap((d) => (d.day === except ? [] : d.items.flatMap((i) => (canSwap(i) ? [placeName(i)] : [])))))];

/** What doesn't fit on a day, in words for the traveler. */
function troubles(plan: TripPlan, day: number, trip: TripInput, at: Positions): string[] {
  let state = startState(townOf(trip.arrival.location));
  for (const d of plan.days) {
    if (d.items.length === 0) {
      state = { ...state, here: undefined, freeAt: 0 };
      continue;
    }
    const { problems, after } = checkOrder(d, state, trip, at, { lastDay: plan.days.length });
    if (d.day === day) return [...new Set(problems.flatMap((p) => p.told ?? []))].filter((t) => !d.warning?.includes(t));
    state = after;
  }
  return [];
}

/** What the traveler's changes broke on a day: `before` had its own quirks, and they knew that plan. */
export function newTroubles(before: TripPlan, now: TripPlan, day: number, trip: TripInput, at: Positions): string[] {
  const known = new Set(troubles(before, day, trip, at));
  return troubles(now, day, trip, at).filter((t) => !known.has(t));
}

/** A repaired day comes back as new objects. Keeps the old ones that say the same, and says which are new. */
export function mergeRepair(before: TripDay, repaired: TripDay): { day: TripDay; changed: TripItem[] } {
  const left = [...before.items];
  const changed: TripItem[] = [];
  const items = repaired.items.map((item): TripItem => {
    if (item.type === 'hop') return item;
    const same = left.findIndex((o) => o.type === item.type && (canMove(o) && canMove(item)
      ? placeName(o) === placeName(item)
      : o.type === 'transport' && item.type === 'transport' && o.from.name === item.from.name && o.to.name === item.to.name));
    const old = same < 0 ? undefined : left.splice(same, 1)[0];
    if (old && old.type !== 'hop' && old.time === item.time) {
      // A shorter stay is all that can differ, and its pin link is one the server may not know.
      return old.type === 'stop' && item.type === 'stop' && old.minutes !== item.minutes ? { ...old, minutes: item.minutes } : old;
    }
    const next = old && canMove(old) && old.type === item.type ? { ...old, time: item.time, ...(item.type === 'stop' && { minutes: item.minutes }) } as Movable
      // One don't-miss per trip, and it isn't up to a repair.
      : item.type === 'stop' ? { ...item, dontMiss: undefined } : item;
    changed.push(next);
    return next;
  });
  return { day: { ...repaired, title: before.title || repaired.title, sleepIn: before.sleepIn, items }, changed };
}
