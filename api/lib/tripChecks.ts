/**
 * Finds what a traveler could not actually do in a planned day: a place in a
 * town they haven't travelled to, a ride that hasn't arrived yet, a flight
 * they would miss, the same sight twice. No model and no network: the caller
 * brings the positions of the towns.
 *
 * When unsure it stays silent. A false alarm costs a rewrite of a good day.
 */
import { distanceKm, type LatLng } from './placeMatch.js';
import { clockMinutes, type TransportMode, type TripDay, type TripItem } from './tripPlan.js';
import type { TripInput } from './types.js';

export interface Problem {
  /** For the model, which gets to fix it. */
  fix: string;
  /** For the traveler, if it can't be fixed. Missing when it would not spoil their day. */
  say?: string;
  /** For a traveler who just changed the day themselves. */
  told?: string;
  /** Not worth asking for the day again, only to be fixed along with something else. */
  minor?: true;
}

export const isSerious = (p: Problem) => !p.minor;

/** Where the days so far leave the traveler. */
export interface TripState {
  /** Unknown when a single day is rewritten without the trip around it. */
  here?: string;
  /** Minutes into the coming day before they are free: a night train arrives at 07:30. */
  freeAt: number;
  /** Places already used. Day 0 is a day we know nothing else about. */
  used: Map<string, { name: string; day: number }>;
  /** Every town they have been in. */
  towns: string[];
}

export type Positions = Map<string, LatLng>;

export interface DayRules {
  lastDay: number;
  /** Where the next day starts, when that is fixed. */
  endsIn?: string;
}

/** Two towns closer than this need no journey of their own in the plan. */
const SAME_TOWN_KM = 15;
/** An airport can be this far from its town. */
const SAME_AREA_KM = 40;
/** What the prompt asks for, and the least that is still fine. */
const AIRPORT_LEAD_ASKED = 120;
const AIRPORT_LEAD = 90;
const STATION_LEAD = 10;
const SLACK = 5;
const MEAL_MINUTES = 30;
const MEAL_TIMES = { breakfast: [4 * 60, 11.5 * 60], lunch: [11 * 60, 16 * 60], dinner: [17 * 60, 24 * 60] };
/** Faster than any real service, in a straight line. */
const TOP_KMH: Record<TransportMode, number> = { train: 300, bus: 100, car: 110, ferry: 75, flight: 900 };
const ARRIVES = { morning: 0, afternoon: 12 * 60, night: 18 * 60 };
const LEAVES = { morning: [0, 12.5 * 60], afternoon: [12 * 60, 19 * 60], night: [17 * 60, 30 * 60] };

export const plain = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/đ/gi, 'd').replace(/ł/gi, 'l').trim();
const key = (name: string) => plain(name).toLowerCase().replace(/^the /, '');
export const townOf = (place: string) => place.split(',')[0].trim();

const isAirport = (name: string) => /\b(airport|aeroporto|aeropuerto|aeroport|flughafen)\b/i.test(plain(name));
/** Walking through the old town again on another day is normal, seeing a museum again is not. */
const OPEN_PLACE = /\b(old town|ancient town|medina|park|parc|parque|parco|town cent(er|re)|square|beach|street|market|promenade|waterfront|plaza|piazza|campo|playa|praia|boulevard|rynek)\b/i;
const GENERIC = /^(airport|station|international|terminal|central|bus|train|the)$/;
/** "Schiphol station" is at "Amsterdam Airport Schiphol", "Porto Campanhã station" is not at "Porto Airport". */
function isAtAirport(stop: { name: string; town: string }, airport: string): boolean {
  if (isAirport(stop.name)) return true;
  const words = (name: string) => key(name).split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !GENERIC.test(w));
  const town = words(stop.town);
  return words(stop.name).some((w) => !town.includes(w) && words(airport).includes(w));
}
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const clock = (at: number) => {
  const m = Math.round(at) % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export function startState(from?: string, used: string[] = []): TripState {
  return { here: from, freeAt: 0, used: new Map(used.map((name) => [`any:${key(name)}`, { name, day: 0 }])), towns: from ? [from] : [] };
}

/** Every town a day names, for looking up where they are. */
export function townsIn(day: TripDay): string[] {
  const towns = day.items.flatMap((i) => (i.type === 'transport' ? [i.from.town, i.to.town] : i.type === 'hop' ? [] : [i.town]));
  return [...new Set([...towns, ...(day.sleepIn ? [day.sleepIn] : [])])];
}

function nearby(at: Positions, a: string, b: string, km: number): boolean {
  if (key(a) === key(b)) return true;
  const [p, q] = [at.get(a), at.get(b)];
  // A town nobody can place proves nothing.
  return !p || !q || distanceKm(p, q) <= km;
}

type Timed = Exclude<TripItem, { type: 'hop' }>;
const nameOf = (i: Timed) => (i.type === 'transport' ? `the ${i.mode} from ${i.from.name}` : i.type === 'meal' ? `${i.meal} at ${i.pick.name}` : i.name);

/** The timed items with their minute of the day (past midnight counts on) and the hops that lead to them. */
export function timeline(day: TripDay): { item: Timed; at: number; hop?: number; index: number }[] {
  const out: { item: Timed; at: number; hop?: number; index: number }[] = [];
  let hop: number | undefined;
  let evening = false;
  day.items.forEach((item, index) => {
    if (item.type === 'hop') { hop = (hop ?? 0) + item.minutes; return; }
    const minutes = minutesOf(item.time);
    out.push({ item, at: evening && minutes < 5 * 60 ? minutes + 24 * 60 : minutes, hop, index });
    evening ||= minutes >= 18 * 60;
    hop = undefined;
  });
  return out;
}

/** How long to stay is a guess, so a stay that runs a little into the next item ends when that starts. */
export function trimStays(day: TripDay): TripDay {
  const items = [...day.items];
  const line = timeline(day);
  line.forEach(({ item, at, index }, i) => {
    const next = line[i + 1];
    if (!next || item.type !== 'stop' || !item.minutes) return;
    const room = next.at - at - (next.hop ?? 0);
    if (item.minutes > room && room >= Math.max(15, item.minutes / 2)) items[index] = { ...item, minutes: room };
  });
  return { ...day, items };
}

const BAG_MINUTES = 15;
const isBagStop = (stop: Extract<TripItem, { type: 'stop' }>) =>
  /\b(bags?|luggage|check ?-?out)\b/i.test(`${stop.lead ?? ''} ${stop.name}`) || (['rest', 'stay'].includes(stop.kind) && /\b(hostel|hotel)\b/i.test(stop.name));

/**
 * Starts the ride to the airport on the last day 2 hours before the flight, and
 * drops what no longer fits. The model tends to send the same late ride again.
 */
export function leaveInTime(day: TripDay, trip: TripInput): TripDay {
  const line = timeline(day);
  const closing = line[line.length - 1];
  if (closing?.item.type !== 'stop' || closing.item.kind !== 'hub' || !isAirport(closing.item.name)) return day;

  // The rides and stations just before it move together.
  let start = line.length - 1;
  while (start > 0 && (line[start - 1].item.type === 'transport' || (line[start - 1].item as { kind?: string }).kind === 'hub')) start--;
  const rides = line.slice(start, -1);
  const last = rides.filter((l) => l.item.type === 'transport').pop();
  if (last?.item.type !== 'transport' || last.item.minutes === undefined) return day;
  const lead = closing.at - (last.at + clockMinutes(last.item)! + (closing.hop ?? 0));
  if (lead >= AIRPORT_LEAD) return day;
  const earlier = AIRPORT_LEAD_ASKED - lead;
  const leaves = rides[0].at - earlier;
  // A real train doesn't leave earlier because we ask: the model has to pick another one.
  if (rides.some(({ item }) => item.type === 'transport' && item.timing === 'checked')) return day;
  // Before 3 in the morning, something else is wrong with the day.
  if (leaves < 3 * 60) return day;

  const wished = (trip.desiredAttractions ?? []).map(key);
  const items: (TripItem | undefined)[] = [...day.items];
  for (const { item, at, index } of rides) items[index] = { ...item, time: clock(at - earlier) };
  let until = leaves - (rides[0].hop ?? 0);
  const before = line.slice(0, start);
  // They still need their bags: that stop moves along, right before the ride.
  const bags = before[before.length - 1];
  if (bags?.item.type === 'stop' && isBagStop(bags.item) && until - BAG_MINUTES < bags.at + BAG_MINUTES) {
    until -= BAG_MINUTES;
    items[bags.index] = { ...bags.item, time: clock(until), minutes: BAG_MINUTES };
    until -= bags.hop ?? 0;
    before.pop();
  }
  const free = until;
  for (const { item, at, hop, index } of before.reverse()) {
    const room = until - at;
    const wants = item.type === 'stop' ? item.minutes ?? 0 : item.type === 'meal' ? MEAL_MINUTES : item.minutes ?? 0;
    if (room >= wants && room >= 0) break;
    if (item.type === 'stop' && room >= Math.max(15, wants / 2)) {
      items[index] = { ...item, minutes: room };
      break;
    }
    // Not ours to drop: the model has to rearrange the day.
    if (item.type === 'transport' || (item.type === 'stop' && wished.includes(key(item.name)))) return day;
    items[index] = undefined;
    if (hop !== undefined) for (let i = index - 1; items[i]?.type === 'hop'; i--) items[i] = undefined;
    until = free;
  }
  return { ...day, items: items.filter((i) => i !== undefined) };
}

export function checkOrder(
  day: TripDay, before: TripState, trip: TripInput, at: Positions, rules: DayRules,
): { problems: Problem[]; after: TripState } {
  const problems: Problem[] = [];
  const add = (fix: string, say?: string, told = say) => { problems.push({ fix, say, told }); };
  const near = (a: string, b: string, km = SAME_TOWN_KM) => nearby(at, a, b, km);
  const used = new Map(before.used);
  const wished = (trip.desiredAttractions ?? []).map(key);
  const towns = [...before.towns];
  const line = timeline(day);
  const [first, last] = [day.day === 1, day.day === rules.lastDay];

  let here = before.here;
  /** Where a jump without a journey started, so that jumping back isn't counted as well. */
  let jumpedFrom: string | undefined;
  /** When the item before is over. */
  let free = before.freeAt;
  let previous: Timed | undefined;
  /** When they got to the airport they are about to leave from. */
  let airportSince: number | undefined;
  /** They have landed and are still at the airport. */
  let landedAt: string | undefined;

  const checkLead = (airport: string, leaves: number, hop: number | undefined) => {
    // A second flight: they are there already.
    if (landedAt !== undefined) return;
    const there = previous?.type === 'transport' || (previous?.type === 'stop' && previous.kind === 'hub' && isAtAirport(previous, airport));
    const since = airportSince ?? (there || hop !== undefined ? free + (hop ?? 0) : undefined);
    if (since === undefined) {
      add(`there is no ride to ${airport}: add a transport item that arrives 2 hours before ${clock(leaves)}`,
        `This plan doesn't say how to get to ${airport}. Aim to be there 2 hours before you leave.`);
    } else if (leaves - since < AIRPORT_LEAD) {
      add(`the traveler reaches ${airport} at ${clock(since)}, but leaves at ${clock(leaves)}: they must be there 2 hours before, so start the ride there ${AIRPORT_LEAD_ASKED - (leaves - since)} minutes earlier and drop what no longer fits`,
        `Leave for ${airport} earlier than shown: be there 2 hours before you fly.`);
    }
  };

  line.forEach(({ item, at: time, hop }, i) => {
    const name = nameOf(item);
    const town = item.type === 'transport' ? item.from.town : item.town;
    const hub = item.type === 'stop' && item.kind === 'hub';
    here ??= town;
    if (hop !== undefined) landedAt = airportSince = undefined;

    // --- Is the traveler free by then?
    if (time < free - SLACK && (previous === undefined || previous.type === 'transport')) {
      const arrival = previous?.type === 'transport' ? `the ${previous.mode} to ${previous.to.town}` : 'the journey of the night before';
      add(`${name} is at ${item.time}, but ${arrival} only arrives at ${clock(free)}: move it later or leave earlier`,
        `The time of ${name} is too tight: ${arrival} arrives around ${clock(free)}.`);
    } else if (previous?.type === 'stop' && time < free - SLACK) {
      add(`${name} is at ${item.time}, but ${previous.name} lasts until ${clock(free)}: shorten or move one of them`, undefined,
        `${previous.name} ends at ${clock(free)}, but ${item.type === 'transport' ? `the ${item.mode} to ${item.to.town} leaves` : `${name} starts`} at ${item.time}.`);
    }

    // --- Is the traveler there?
    const hopped = hop !== undefined || (item.type === 'transport' && item.mode === 'flight') || hub || (item.type === 'transport' && isAirport(item.from.name));
    // We may not know where a town is, but a later ride there says that it is somewhere else.
    const early = !hub && item.type !== 'transport' && hop === undefined && key(town) !== key(here) && !(at.has(town) && at.has(here))
      && line.slice(i + 1).some((l) => l.item.type === 'transport' && key(l.item.to.town) === key(town));
    if (early || !near(town, here, hopped ? SAME_AREA_KM : SAME_TOWN_KM)) {
      if (jumpedFrom !== undefined && near(town, jumpedFrom)) {
        jumpedFrom = undefined;
      } else {
        add(item.type === 'transport'
          ? `${name} at ${item.time} leaves from ${town}, but the traveler is in ${here} then`
          : `${name} at ${item.time} is in ${town}, but the traveler is in ${here} then: add the transport item that takes them there, or pick a place in ${here}`,
        `This plan doesn't show how to get from ${here} to ${town}. Look that journey up before you go.`);
        jumpedFrom = here;
      }
      here = town;
    } else if (hop !== undefined && !near(town, here)) {
      here = town;
    }
    towns.push(town);

    // --- Airports
    if (landedAt !== undefined && !hub && item.type !== 'transport' && !isAirport(name)) {
      add(`there is no ride from ${landedAt} into town: add a transport item before ${name}`,
        `This plan doesn't show the ride from ${landedAt} into town.`);
      landedAt = undefined;
    }

    if (item.type === 'transport') {
      if (item.mode === 'flight') checkLead(item.from.name, time, hop);
      const [from, to] = [at.get(item.from.town), at.get(item.to.town)];
      const km = from && to ? distanceKm(from, to) : 0;
      const least = (km / TOP_KMH[item.mode]) * 60;
      // Far too fast means that we have the wrong town, not that the plan does.
      if (item.minutes !== undefined && km > SAME_AREA_KM && item.minutes < least && item.minutes > least / 3) {
        add(`${item.minutes} minutes is too short for the ${item.mode} from ${item.from.town} to ${item.to.town}, ${Math.round(km)} km in a straight line`,
          `Check the ${item.mode} from ${item.from.town} to ${item.to.town}: it takes longer than shown.`);
      }
      here = item.to.town;
      towns.push(here);
      jumpedFrom = undefined;
      free = time + (clockMinutes(item) ?? 0);
      landedAt = item.mode === 'flight' ? item.to.name : undefined;
      airportSince = item.mode !== 'flight' && isAirport(item.to.name) ? free : undefined;
    } else if (item.type === 'meal') {
      const [from, to] = MEAL_TIMES[item.meal];
      if (time < from || time > to) add(`${item.meal} at ${item.time} is at the wrong time of day: move it, or leave it out`);
      if (line.some((l, k) => k < i && l.item.type === 'meal' && l.item.meal === item.meal)) add(`${item.meal} is there twice: keep one`);
      free = time + MEAL_MINUTES;
    } else if (hub) {
      const leaving = last && i === line.length - 1;
      if (leaving && isAirport(item.name)) {
        checkLead(item.name, time, hop);
      } else if (leaving && previous?.type === 'transport' && time - free < STATION_LEAD) {
        add(`the traveler reaches ${item.name} at ${clock(free)}, but leaves at ${item.time}: they must be there 30 minutes before`,
          `Leave for ${item.name} earlier than shown: this plan cuts it close.`);
      }
      if (first && i === 0 && isAirport(item.name)) landedAt = item.name;
      else if (isAirport(item.name) && landedAt === undefined) airportSince ??= time;
      free = time;
    } else {
      free = time + (item.minutes ?? 0);
    }

    // --- Has it been used before?
    const again = item.type === 'meal' ? item.pick.name
      : item.type === 'stop' && ['sight', 'activity', 'nightlife'].includes(item.kind) && !/\b(back|return)\b/i.test(item.lead ?? '') ? item.name
        : undefined;
    if (again !== undefined && !wished.includes(key(again))) {
      // Lunch at the market they visit is fine, and so is the same breakfast every day.
      const id = `${item.type === 'meal' ? 'meal' : 'stop'}:${key(again)}`;
      const earlier = used.get(id) ?? used.get(`any:${key(again)}`);
      if (!earlier) {
        used.set(id, { name: again, day: day.day });
      } else if (item.type !== 'meal' && earlier.day !== day.day && OPEN_PLACE.test(plain(again))) {
        problems.push({ fix: `${again} is already in the plan: pick a different place if there is a good one`, minor: true });
      } else if (item.type !== 'meal' || earlier.day === day.day) {
        add(`${again} is already in the plan${earlier.day > 0 ? ` on day ${earlier.day}` : ''}: pick a different place`, undefined,
          `${again} is already in your plan${earlier.day > 0 ? ` on day ${earlier.day}` : ''}.`);
      } else if (item.meal !== 'breakfast') {
        problems.push({ fix: `${again} is already in the plan: pick a different place for ${item.meal} if there is a good one`, minor: true });
      }
    }
    previous = item;
  });

  // --- The two ends of the trip
  const [opening, closing] = [line[0], line[line.length - 1]];
  const { arrival, departure } = trip;
  if (first && arrival.time && opening.at < ARRIVES[arrival.time]) {
    add(`day 1 starts at ${opening.item.time}, but the traveler arrives in the ${arrival.time}`, undefined,
      `This day starts at ${opening.item.time}, but you arrive in the ${arrival.time}.`);
  }
  if (last) {
    const home = townOf(departure.location);
    if (here && !near(here, home, SAME_AREA_KM)) {
      add(`the trip ends in ${here}, but the traveler departs from ${home}`,
        `This plan ends in ${here}, not in ${home}. Look up the journey to ${home} before you go.`);
    }
    if (closing.item.type !== 'stop' || closing.item.kind !== 'hub') {
      add(`the day must end with the "Depart from" stop, kind hub, in ${home}`, undefined, `This day doesn't end with your departure from ${home}.`);
    } else if (departure.time && (closing.at < LEAVES[departure.time][0] || closing.at > LEAVES[departure.time][1])) {
      add(`the traveler departs in the ${departure.time}, not at ${closing.item.time}`);
    }
  }
  const night = last ? undefined : rules.endsIn ?? day.sleepIn;
  // On a night train they sleep on the way.
  if (night && here && free <= 24 * 60 && !near(here, night)) {
    add(`the day ends in ${here}, but the traveler sleeps in ${night}: add the transport item that takes them there`,
      `This plan doesn't show how to get from ${here} to ${night}. Look that journey up before you go.`);
  }
  return { problems, after: { here, freeAt: Math.max(0, free - 24 * 60), used, towns } };
}

/** Towns the traveler asked for that the plan never goes to. */
export function missedStops(trip: TripInput, state: TripState, at: Positions): string[] {
  return (trip.stops ?? []).map(townOf).filter((stop) => !state.towns.some((t) => nearby(at, t, stop, SAME_AREA_KM)));
}

/** Words that say what kind of place a wish is, not which one. */
const KINDS = new Set(['lake', 'mount', 'mountain', 'island', 'beach', 'monastery', 'temple', 'museum', 'castle', 'palace', 'park', 'national', 'city', 'town', 'tower', 'market', 'trip', 'visit', 'tour', 'from', 'with', 'near', 'some', 'like', 'want', 'the']);

/** Wishes that none of these texts names. One telling word is enough: "Lake Como" is there when Como is. */
export function wishesLeftOut(wishes: string[] | undefined, texts: string[]): string[] {
  const words = (s: string) => plain(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const found = [...new Set(texts.flatMap(words))];
  // "Cenotes" is there when "Cenote Ik Kil" is.
  const alike = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 3 && Math.abs(a.length - b.length) <= 2 && (a.startsWith(b) || b.startsWith(a)));
  return (wishes ?? []).filter((wish) => {
    const telling = words(wish).filter((w) => w.length > 2 && !KINDS.has(w));
    return telling.length > 0 && !telling.some((w) => found.some((f) => alike(f, w)));
  });
}
