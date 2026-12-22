/** Gives the planner real departures, and checks the rides it plans against them. */
import { distanceKm, type LatLng } from './placeMatch.js';
import { clock, plain, townOf, type Positions, type Problem } from './tripChecks.js';
import { clockMinutes, dateOfDay, type TransportItem, type TripDay, type TripItem } from './tripPlan.js';
import { directRides, journeys, timetablesFor, type Journey, type Ride, type RideMode } from './timetables.js';
import type { TripInput } from './types.js';

/** Closer towns are linked by local transport, which the files leave out. */
const MIN_KM = 25;
/** Per leg, spread over the day. */
const SHOWN: Record<RideMode, number> = { train: 8, bus: 4, ferry: 6 };
/** A planned ride this close to a real one is meant to be that one. */
const SNAP_MINUTES = 45;
/** With fewer rides a day our file may only have the night train, and not the hourly local one. */
const MIN_RIDES = 3;
/** So then it only counts as the planned ride when it leaves about then and takes about as long. */
const SURE_MINUTES = 10;
const SURE_SHARE = 0.25;
const MEAL_MINUTES = 25;
/** Nobody plans to leave between midnight and this. */
const EARLIEST = 5 * 60;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const isAirport = (name: string) => /\b(airport|aeroporto|aeropuerto|aeroport|flughafen)\b/i.test(plain(name));
const isPublic = (mode: string): mode is RideMode => mode in SHOWN;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const rideText = (r: Ride) => `${clock(r.leaves)}–${clock(r.arrives)}${r.arrives >= 24 * 60 ? ' (next day)' : ''} ${r.mode} ${r.line}, ${r.from} to ${r.to}, ${r.minutes} minutes`;

function spread<T>(list: T[], most: number): T[] {
  return list.length <= most ? list : Array.from({ length: most }, (_, i) => list[Math.round((i * (list.length - 1)) / (most - 1))]);
}

/** The journeys of one leg, each with the weekdays it runs on. */
function legLines(byDay: Map<string, Journey[]>): string[] {
  const all = new Map<string, { journey: Journey; days: string[] }>();
  for (const [day, list] of byDay) {
    const awake = list.filter((j) => j.leaves >= EARLIEST);
    for (const journey of awake.length > 0 ? awake : list) {
      const text = journey.rides.map(rideText).join(', then ');
      const known = all.get(text) ?? { journey, days: [] };
      known.days.push(day);
      all.set(text, known);
    }
  }
  const main = (j: Journey) => (j.rides.find((r) => r.mode !== 'bus') ?? j.rides[0]).mode;
  const entries = [...all].sort(([, a], [, b]) => a.journey.leaves - b.journey.leaves);
  return (Object.keys(SHOWN) as RideMode[]).flatMap((mode) => {
    const some = entries.filter(([, e]) => main(e.journey) === mode);
    // One that runs every day fits wherever the plan puts it.
    const daily = some.filter(([, e]) => e.days.length === byDay.size);
    return spread(daily.length >= SHOWN[mode] ? daily : some, SHOWN[mode])
      .map(([text, e]) => `  - ${text}${e.days.length < byDay.size ? ` (only ${e.days.join(', ')})` : ''}`);
  });
}

/** The part of the prompt with the real departures between the towns of the trip, or ''. */
export async function realDepartures(trip: TripInput, known: Map<string, LatLng> = new Map()): Promise<string> {
  const places = [trip.arrival.location, ...(trip.stops ?? []), trip.departure.location];
  const tables = await timetablesFor([...known.values()]);
  if (tables.length === 0) return '';
  const dates = new Map<string, string>();
  for (let n = 1; n <= 7; n++) {
    const date = dateOfDay(trip.arrival.date, n);
    if (date <= trip.departure.date) dates.set(DAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7], date);
  }
  const legs = new Map<string, string[]>();
  places.slice(1).forEach((place, i) => {
    const [from, to] = [known.get(places[i]), known.get(place)];
    if (!from || !to || distanceKm(from, to) < MIN_KM) return;
    const byDay = new Map([...dates].map(([day, date]) => [day, journeys(tables, from, to, date)]));
    const lines = legLines(byDay);
    // Italy's trains, for one, are in none of the files.
    const trains = Math.max(...[...byDay.values()].map((list) => list.filter((j) => j.rides.every((r) => r.mode === 'train')).length));
    const note = trains < MIN_RIDES ? ' (we don\'t know every train here: if a train or ferry is the usual way, plan that with your best estimate)' : '';
    if (lines.length > 0) legs.set(`- ${townOf(places[i])} to ${townOf(place)}${note}:`, lines);
  });
  if (legs.size === 0) return '';
  return [
    '**🚆 REAL DEPARTURES (from timetables, local times):**',
    'For these journeys, pick one from the list that fits the day and copy its departure time, minutes and stations. "then" means a change: write a `transport` item for each ride. Plan the rest of the day around it.',
    ...[...legs].flat(2),
    '',
  ].join('\n');
}

/** The timetables have it, so the plan can say so. */
const withRide = (item: TransportItem, ride: Ride): TransportItem => ({
  ...item, time: clock(ride.leaves), minutes: ride.minutes, line: ride.line, timing: 'checked', checkedOn: ride.checked,
  clockChange: ride.arrives - ride.leaves - ride.minutes || undefined,
  from: { ...item.from, name: ride.from }, to: { ...item.to, name: ride.to },
});

/** "Arrive at Seville bus station" comes when the ride does. The model forgets that clocks differ. */
function withArrivals(items: TripItem[]): TripItem[] {
  return items.map((item, i) => {
    if (item.type !== 'stop' || item.kind !== 'hub' || /depart|leave/i.test(item.lead ?? '')) return item;
    const ride = items[i - 1];
    if (ride?.type !== 'transport' || ride.timing !== 'checked' || ride.to.town !== item.town) return item;
    const arrives = minutesOf(ride.time) + clockMinutes(ride)!;
    return arrives < 24 * 60 && minutesOf(item.time) < arrives ? { ...item, time: clock(arrives) } : item;
  });
}

/**
 * Puts the real departure in place of each planned ride that comes close to
 * one, and reports a ride at a time when nothing leaves. A ride the timetables
 * don't have stays "estimated".
 */
export async function matchRides(day: TripDay, at: Positions): Promise<{ day: TripDay; problems: Problem[] }> {
  const problems: Problem[] = [];
  const tables = await timetablesFor([...at.values()]);
  if (tables.length === 0) return { day, problems };
  let evening = false;
  const items = day.items.map((item, i) => {
    if (item.type === 'hop') return item;
    const planned = minutesOf(item.time);
    const nextDay = evening && planned < 5 * 60;
    evening ||= planned >= 18 * 60;
    if (item.type !== 'transport' || !isPublic(item.mode)) return item;
    const [startsAt, endsAt] = [item.from, item.to].map((e) => (isAirport(e.name) ? isAirport : undefined));
    const [from, to] = [at.get(item.from.town), at.get(item.to.town)];
    if (!from || !to || distanceKm(from, to) < MIN_KM) return item;
    const rides = directRides(tables, from, to, nextDay ? dateOfDay(day.date, 2) : day.date, { startsAt, endsAt }).filter((r) => r.mode === item.mode);
    // Leaving later is easier to fit in than leaving earlier.
    const off = (r: Ride) => (r.leaves >= planned ? r.leaves - planned : (planned - r.leaves) * 1.5);
    const byDistance = [...rides].sort((a, b) => off(a) - off(b));
    const [best] = byDistance;
    const sure = best && (rides.length >= MIN_RIDES || (off(best) <= SURE_MINUTES
      && Math.abs(best.minutes - (item.minutes ?? best.minutes)) <= best.minutes * SURE_SHARE));
    if (sure && off(best) <= SNAP_MINUTES) {
      const before = day.items.slice(0, i).reverse().find((b) => b.type !== 'hop');
      if (before?.type === 'meal' && !nextDay && best.leaves < minutesOf(before.time) + MEAL_MINUTES) {
        problems.push({ fix: `${before.meal} at ${before.time} leaves no time for the ${item.mode} at ${clock(best.leaves)}: move it or leave it out` });
      }
      return withRide(item, best);
    }
    // An airport has shuttles that no file knows.
    if (rides.length >= MIN_RIDES && !startsAt && !endsAt) {
      const real = byDistance.slice(0, 5).sort((a, b) => a.leaves - b.leaves);
      problems.push({
        fix: `no ${item.mode} leaves ${item.from.town} for ${item.to.town} at ${item.time}. Take one of these: ${real.map(rideText).join('; ')}`,
        say: `Look up the ${item.mode} from ${item.from.town} to ${item.to.town}: we couldn't find one at ${item.time}.`,
      });
    }
    return item;
  });
  return { day: { ...day, items: withArrivals(items) }, problems };
}
