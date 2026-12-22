/**
 * Real trains, buses and ferries between towns, from open timetables. The
 * files come from scripts/build-timetables.py; sources and licences:
 * data/timetables/NOTICE.md. Europe only, and with gaps: that a ride isn't
 * here does not mean that it doesn't exist.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { logger } from './log.js';
import { distanceKm, type LatLng } from './placeMatch.js';

/** Keep the same as SOURCES in scripts/build-timetables.py. */
const SOURCES = ['germany', 'netherlands', 'finland', 'poland', 'spain', 'france', 'eurostar', 'flixbus', 'blablacar'];
const EUROPE = { south: 34, north: 71, west: -11, east: 42 };
/** A station this far from the centre still serves the town. */
const STATION_KM = 15;
const DAY = 24 * 60;

export type RideMode = 'train' | 'bus' | 'ferry';

/** What the script writes. */
export interface TimetableFile {
  /** YYYY-MM-DD */
  checked: string;
  /** Name, position, and minutes to add to the times of the file to get the local time. */
  stops: [string, number, number, number?][];
  paths: {
    mode: RideMode;
    by: string;
    /** Four numbers per stop: which one, arrival and departure in minutes since the start, and 1 (nobody gets on) + 2 (nobody gets off). */
    calls: number[];
    /** Start in minutes after midnight, the weekdays (Monday is 1, Tuesday 2, Wednesday 4), and the name of the line. */
    runs: [number, number, string][];
  }[];
}

export interface Ride {
  mode: RideMode;
  /** "EC 43", or the company when the line has no name. */
  line: string;
  from: string;
  to: string;
  /** Local time, in minutes after midnight of the day asked for. */
  leaves: number;
  arrives: number;
  /** Time on board: the two ends can be in different time zones. */
  minutes: number;
  /** The day the timetable was read. */
  checked: string;
}

export interface Journey {
  /** One, or two with a change. */
  rides: Ride[];
  leaves: number;
  arrives: number;
}

export interface Timetable extends TimetableFile {
  /** For each stop, the paths that call there and at which place in their row. */
  callsAt: [number, number][][];
}

export function openTimetable(file: TimetableFile): Timetable {
  const callsAt: [number, number][][] = file.stops.map(() => []);
  file.paths.forEach((path, p) => {
    for (let i = 0; i < path.calls.length; i += 4) callsAt[path.calls[i]].push([p, i / 4]);
  });
  return { ...file, callsAt };
}

let loaded: Promise<Timetable[]> | undefined;

async function load(source: string): Promise<Timetable[]> {
  try {
    const file = await readFile(join(process.cwd(), 'data', 'timetables', `${source}.json.gz`));
    return [openTimetable(JSON.parse((await promisify(gunzip)(file)).toString('utf8')))];
  } catch (error) {
    logger.error({ source, err: error instanceof Error ? error.message : error }, 'TIMETABLES: could not read the file');
    return [];
  }
}

const inEurope = (p: LatLng) => p.lat > EUROPE.south && p.lat < EUROPE.north && p.lng > EUROPE.west && p.lng < EUROPE.east;

/** Empty when none of the points is in Europe. */
export async function timetablesFor(points: LatLng[]): Promise<Timetable[]> {
  if (!points.some(inEurope)) return [];
  loaded ??= Promise.all(SOURCES.map(load)).then((tables) => tables.flat());
  return loaded;
}

/** Short names in the files for trains that people know by another one. */
const KNOWN_AS: Record<string, string> = { THA: 'Eurostar', TGD: 'TGV', ES: 'European Sleeper', NJ: 'Nightjet', 'SNCF VOYAGEURS': 'SNCF' };

/** What a traveler would call it. "FRPNO -> NLAMA 9351" and "651A" are codes only the company knows. */
function lineName(mode: RideMode, company: string, name: string): string {
  const by = KNOWN_AS[company] ?? company.replace(/-eu$/, '');
  const line = name.replace(/\(.*?\)/g, ' ').replace(/\S+ -> \S+/, ' ').replace(/^(\S+) \1\b/, '$1').replace(/\s+/g, ' ').trim();
  if (!line || (mode === 'train' && /^\d{1,3}[A-Z]?$/.test(line))) return by;
  // A bus line is only a number, and a ticket is only good with one company.
  return /^\d/.test(line) || (mode === 'bus' && !line.toLowerCase().includes(by.toLowerCase())) ? `${by} ${line}` : KNOWN_AS[line] ?? line;
}

/** "MADRID-PUERTA DE ATOCHA" is written as "Madrid-Puerta de Atocha". */
function tidy(raw: string): string {
  const name = raw.replace(/^S\+U /, '');
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[^\p{L}])(\p{L}+)/gu, (_, before: string, word: string) =>
    before + (before && /^(de|do|da|del|la|sur|a|le|les|et)$/.test(word) ? word : word[0].toUpperCase() + word.slice(1)));
}

/** For each path that calls near the point: the stops there, nearest first. */
function pathsNear(table: Timetable, point: LatLng): Map<number, { place: number; km: number }[]> {
  const found = new Map<number, { place: number; km: number }[]>();
  table.stops.forEach(([, lat, lng], stop) => {
    if (Math.abs(lat - point.lat) > 0.2) return;
    const km = distanceKm(point, { lat, lng });
    if (km > STATION_KM) return;
    for (const [path, place] of table.callsAt[stop]) {
      const near = found.get(path) ?? [];
      near.push({ place, km });
      found.set(path, near);
    }
  });
  for (const near of found.values()) near.sort((a, b) => a.km - b.km);
  return found;
}

/** Monday is 0. */
const weekdayOf = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

/** The rides along a path from one of its stops to a later one, leaving between midnight and `until`. */
function ridesAlong(table: Timetable, p: number, from: number, to: number, date: string, until = DAY): Ride[] {
  const { mode, by, calls, runs } = table.paths[p];
  const [a, b] = [table.stops[calls[from * 4]], table.stops[calls[to * 4]]];
  const [out, back] = [calls[from * 4 + 2], calls[to * 4 + 1]];
  const today = weekdayOf(date);
  const rides: Ride[] = [];
  for (const [start, week, name] of runs) {
    // A night train that started yesterday can still pick someone up today.
    for (let ago = until > DAY ? -1 : 0; ago <= 2; ago++) {
      const leaves = start + out + (a[3] ?? 0) - ago * DAY;
      if (leaves < 0 || leaves >= until || !(week & (1 << ((today - ago + 7) % 7)))) continue;
      rides.push({
        mode, line: lineName(mode, by, name), from: tidy(a[0]), to: tidy(b[0]), leaves,
        arrives: start + back + (b[3] ?? 0) - ago * DAY, minutes: back - out, checked: table.checked,
      });
    }
  }
  return rides;
}

const canGetOn = (t: Timetable, path: number, place: number) => !(t.paths[path].calls[place * 4 + 3] & 1);
const canGetOff = (t: Timetable, path: number, place: number) => !(t.paths[path].calls[place * 4 + 3] & 2);

/** The same train is in the timetable of each country it runs through. */
function withoutDoubles(rides: Ride[]): Ride[] {
  const kept: Ride[] = [];
  for (const r of rides.sort((a, b) => a.leaves - b.leaves || a.arrives - b.arrives)) {
    if (!kept.some((k) => k.mode === r.mode && r.leaves - k.leaves <= 3 && Math.abs(r.arrives - k.arrives) <= 10)) kept.push(r);
  }
  return kept;
}

/** Fewer than this, and what is less convenient is worth knowing too. */
const ENOUGH = 3;
/** The rides that fit best for each way to travel, or all of them when only a few do. */
const preferring = <T>(list: T[], modeOf: (x: T) => RideMode, fits: (x: T) => boolean): T[] => (['train', 'bus', 'ferry'] as const).flatMap((mode) => {
  const all = list.filter((x) => modeOf(x) === mode);
  const good = all.filter(fits);
  return good.length >= ENOUGH ? good : all;
});
const CENTRAL_KM = 7;

type StationTest = (name: string) => boolean;

/** Every ride without a change on this date, by departure. The tests can ask for certain stations, such as the airport. */
export function directRides(
  tables: Timetable[], from: LatLng, to: LatLng, date: string, { startsAt, endsAt }: { startsAt?: StationTest; endsAt?: StationTest } = {},
): Ride[] {
  const found = tables.flatMap((table) => {
    const ends = pathsNear(table, to);
    return [...pathsNear(table, from)].flatMap(([path, starts]) => {
      const nameAt = (place: number) => table.stops[table.paths[path].calls[place * 4]][0];
      const start = starts.find((s) => canGetOn(table, path, s.place) && (!startsAt || startsAt(nameAt(s.place))));
      const end = start && ends.get(path)?.find((e) => e.place > start.place && canGetOff(table, path, e.place) && (!endsAt || endsAt(nameAt(e.place))));
      if (!start || !end) return [];
      const far = Math.max(start.km, end.km);
      return ridesAlong(table, path, start.place, end.place, date).map((ride) => ({ ride, far }));
    });
  });
  return withoutDoubles(preferring(found, (f) => f.ride.mode, (f) => f.far <= CENTRAL_KM).map((f) => f.ride));
}

const MIN_CHANGE = 10;
/** To another station or another company. */
const MIN_WALK = 20;
const MAX_CHANGE = 120;
const WALK_KM = 0.5;
const CELL = 0.01;

/** Journeys with one change on this date. */
function withOneChange(tables: Timetable[], from: LatLng, to: LatLng, date: string): Journey[] {
  const whole = distanceKm(from, to);
  const onTheWay = (p: LatLng) => distanceKm(from, p) + distanceKm(p, to) <= whole * 1.5 + 30
    && distanceKm(from, p) > STATION_KM && distanceKm(p, to) > STATION_KM;
  const cell = (lat: number, lng: number) => `${Math.floor(lat / CELL)},${Math.floor(lng / CELL)}`;
  const second = new Map<string, { at: LatLng; ride: Ride }[]>();
  const spot = (table: Timetable, path: number, place: number): LatLng => {
    const [, lat, lng] = table.stops[table.paths[path].calls[place * 4]];
    return { lat, lng };
  };
  for (const table of tables) {
    for (const [path, ends] of pathsNear(table, to)) {
      const end = ends.find((e) => canGetOff(table, path, e.place));
      if (!end) continue;
      for (let place = 0; place < end.place; place++) {
        const at = spot(table, path, place);
        if (!canGetOn(table, path, place) || !onTheWay(at)) continue;
        const key = cell(at.lat, at.lng);
        const here = second.get(key) ?? [];
        here.push(...ridesAlong(table, path, place, end.place, date, 2 * DAY).map((ride) => ({ at, ride })));
        second.set(key, here);
      }
    }
  }
  const found: Journey[] = [];
  for (const table of tables) {
    for (const [path, starts] of pathsNear(table, from)) {
      const start = starts.find((s) => canGetOn(table, path, s.place));
      if (!start) continue;
      for (let place = start.place + 1; place < table.paths[path].calls.length / 4; place++) {
        const at = spot(table, path, place);
        if (!canGetOff(table, path, place) || !onTheWay(at)) continue;
        const next = [-1, 0, 1].flatMap((y) => [-1, 0, 1].flatMap((x) => second.get(cell(at.lat + y * CELL, at.lng + x * CELL)) ?? []))
          .filter((n) => distanceKm(at, n.at) <= WALK_KM);
        if (next.length === 0) continue;
        for (const first of ridesAlong(table, path, start.place, place, date)) {
          let best: Ride | undefined;
          for (const { ride } of next) {
            const wait = ride.leaves - first.arrives;
            const least = ride.from === first.to && ride.mode === first.mode ? MIN_CHANGE : MIN_WALK;
            if (wait >= least && wait <= MAX_CHANGE && (!best || ride.arrives < best.arrives)) best = ride;
          }
          if (best) found.push({ rides: [first, best], leaves: first.leaves, arrives: best.arrives });
        }
      }
    }
  }
  return found;
}

/** The sensible ways to go on this date: no journey that leaves earlier and arrives later than another. */
export function journeys(tables: Timetable[], from: LatLng, to: LatLng, date: string): Journey[] {
  const rides = directRides(tables, from, to, date);
  const quickest = new Map<RideMode, number>();
  for (const r of rides) quickest.set(r.mode, Math.min(r.minutes, quickest.get(r.mode) ?? Infinity));
  // Not the train that stops everywhere, when there are faster ones.
  const direct = preferring(rides, (r) => r.mode, (r) => r.minutes <= quickest.get(r.mode)! * 1.25 + 10).map((r): Journey => ({ rides: [r], leaves: r.leaves, arrives: r.arrives }));
  const changing = direct.filter((j) => j.rides[0].mode !== 'bus').length < ENOUGH ? withOneChange(tables, from, to, date)
    // Nobody wants to change in the middle of the night, or to a bus when there is a direct one.
    .filter((j) => j.rides[1].leaves % DAY >= 5 * 60 && (direct.length < ENOUGH || j.rides.every((r) => r.mode !== 'bus'))) : [];
  const all = [...direct, ...changing];
  const length = (j: Journey) => j.arrives - j.leaves;
  const fastest = Math.min(...all.map(length));
  // A bus is worth showing next to a faster train: it is often cheaper.
  const kind = (j: Journey) => [...new Set(j.rides.map((r) => r.mode))].join('+');
  const beats = (a: Journey, b: Journey) => a !== b && a.rides.length <= b.rides.length
    && (b.rides.length > 1 || kind(a) === kind(b)) && a.leaves >= b.leaves && a.arrives <= b.arrives;
  const sensible = all.filter((j) => j.rides.length === 1 || length(j) <= fastest * 1.5 + 30);
  return sensible
    .filter((j, i) => !sensible.some((o, k) => beats(o, j) && (!beats(j, o) || k < i)))
    .sort((a, b) => a.leaves - b.leaves);
}
