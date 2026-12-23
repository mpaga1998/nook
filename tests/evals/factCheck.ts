/**
 * Finds mistakes a traveler would run into in a planner itinerary: wrong
 * times, wrong towns and impossible days. No network and no model, so the
 * same itinerary always gets the same score.
 *
 * It reads the text version of a trip (`- **09:00** [Name](mapbox:Venue|City) …`).
 * When unsure it stays silent: a missed mistake is better than a false one.
 */
import type { TripInput } from '../../api/lib/types.js';
import { distanceKm, type LatLng } from '../../api/lib/placeMatch.js';
import { plain, wishesLeftOut } from '../../api/lib/tripChecks.js';
import { splitItinerary } from '../../src/features/itinerary/itinerarySections.js';
import { LEGS, CLOSURES, type Leg, type Mode } from './tripFacts.js';

export type VenueResult = 'here' | 'elsewhere' | 'unknown';

export interface Issue {
  /** A repeated sight is reported but is not a mistake: going back can be the plan. */
  kind: 'wrong time' | 'wrong town' | 'impossible day' | 'left out' | 'repeated sight';
  day: number;
  what: string;
  line: string;
}

export interface Lookups {
  /** Position of each town the itinerary's links name. */
  towns: Map<string, LatLng>;
  /** Keyed by venueKey(). */
  venues: Map<string, VenueResult>;
  /** Keyed by venueKey(): every spot near its town with that name. */
  spots?: Map<string, LatLng[]>;
}

export interface Venue { name: string; city: string; label: string }

interface Stop {
  day: number;
  minutes: number;
  text: string;
  venues: Venue[];
}

/** Two towns closer than this need no journey of their own in the plan. */
const SAME_TOWN_KM = 15;
/** An airport can be this far from its town, and Hvar is also an island. */
const SAME_AREA_KM = 40;
/** A direct departure may be this far off the timetable. */
const DEPARTURE_SLACK_MIN = 20;

const ALIASES: Record<string, string> = {
  krakow: 'Krakow', milano: 'Milan', roma: 'Rome', firenze: 'Florence', venezia: 'Venice', sevilla: 'Seville',
  lisboa: 'Lisbon', 'ho chi minh': 'Ho Chi Minh City', saigon: 'Ho Chi Minh City', wien: 'Vienna', beograd: 'Belgrade',
  marrakesh: 'Marrakech', fez: 'Fes', fira: 'Santorini', thira: 'Santorini', 'aguas calientes': 'Machu Picchu',
  'machu picchu pueblo': 'Machu Picchu', cdmx: 'Mexico City', cuzco: 'Cusco', 'oaxaca city': 'Oaxaca',
  'oaxaca de juarez': 'Oaxaca', 'hvar town': 'Hvar', 'korcula town': 'Korcula', praha: 'Prague', 'santorini island': 'Santorini',
  'naxos town': 'Naxos', chora: 'Naxos', 'vatican city': 'Rome',
};

/** One spelling per town: "Kraków" and "Krakow, Poland" are both "Krakow". */
export function townName(name: string): string {
  const base = plain(name.split(',')[0]);
  return ALIASES[base.toLowerCase()] ?? base;
}

export function venueKey(v: Pick<Venue, 'name' | 'city'>): string {
  return `${plain(v.name).toLowerCase()}|${townName(v.city).toLowerCase()}`;
}

const LINK = /\[([^\]]+)\]\(mapbox:((?:[^()|]|\([^()]*\))+)\|([^)]+)\)/g;
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

export function parseStops(markdown: string): Stop[] {
  const stops: Stop[] = [];
  for (const { day, body } of splitItinerary(markdown).sections) {
    if (day === null) continue;
    for (const line of body.split('\n')) {
      if (/before you go/i.test(line)) continue;
      const m = line.match(/^\s*[-*•]\s*[^*]{0,40}\*\*~?(\d{1,2}):(\d{2})[^*]*\*\*\s*(.*)$/);
      if (!m) continue;
      stops.push({
        day,
        minutes: Number(m[1]) * 60 + Number(m[2]),
        text: m[3].replace(LINK, '$1'),
        venues: [...m[3].matchAll(LINK)].map((l) => ({ label: l[1], name: decode(l[2]).trim(), city: decode(l[3]).trim() })),
      });
    }
  }
  return stops;
}

export function venuesOf(markdown: string): Venue[] {
  const seen = new Map<string, Venue>();
  for (const v of parseStops(markdown).flatMap((s) => s.venues)) if (!seen.has(venueKey(v))) seen.set(venueKey(v), v);
  return [...seen.values()];
}

const MODES: [Mode, RegExp][] = [
  ['train', /\b(trains?|rail|railway|railjet|ice|ec|eurocity|intercity|ave|avlo|alfa pendular|frecciarossa|italo|eurostar|shinkansen|nozomi|hikari|sgr|madaraka|sleeper|jr|rapid|tgv|thalys|trenitalia|renfe|oncf|peru ?rail|inca ?rail)\b/i],
  ['bus', /\b(bus|buses|coach|flixbus|minivan|colectivo)\b/i],
  ['ferry', /\b(ferry|ferries|catamaran|boat|hydrofoil)\b/i],
  ['fly', /\b(fly|flight|flights|plane)\b/i],
];
const TRAVEL = /\b(transfer|taxi|grab|uber|bolt|drive|shuttle|van|depart|head|travel|return|arrive|back to|continue to|cross)\b|→/i;
const MEAL = /^\W*(late |early |quick |last |easy |light )?(breakfast|brunch|lunch|dinner|coffee|snack|drinks?)\b/i;
/** Waiting at the station isn't leaving yet. */
const WAITING = /^\W*(check[- ]?in|be at|arrive (early )?at|pick up|collect|buy|book)\b.*\bfor\b/i;
const AIRPORT = /\b(airport|aeroporto|aeropuerto|aéroport|flughafen)\b/i;
/** A ride to the station, whose minutes say nothing about the journey that follows. */
const TO_STATION = /^\W*(grab|taxi|petit taxi|uber|bolt|metro|tram|head|go|walk|transfer|airport bus|leave)\b/i;
const HUB = /\b(station|airport|port|terminal|hbf|hauptbahnhof|centrale|termini|główny|hotel|hostel|centre|center|old town)\b/i;

const modesOf = (text: string) => MODES.filter(([, re]) => re.test(text)).map(([m]) => m);

/** Every length of time in a text, as [shortest, longest] minutes. "6h 30m", "2h15", "3–4 hours", "25–35 min". */
export function durations(text: string): [number, number][] {
  const out: [number, number][] = [];
  const HOURS = String.raw`(\d+(?:[.,]\d+)?)\s*(?:hours?|hrs?|h)(?:\s*(\d{1,2})(?:\s*(?:minutes?|mins?|m))?)?\b`;
  const num = (s: string) => Number(s.replace(',', '.'));
  let rest = text;
  const take = (re: RegExp, toRange: (m: RegExpMatchArray) => [number, number]) => {
    rest = rest.replace(re, (...args) => {
      out.push(toRange(args as unknown as RegExpMatchArray));
      return ' ';
    });
  };
  take(new RegExp(`${HOURS}\\s*(?:–|-|to)\\s*${HOURS}`, 'gi'), (m) =>
    [num(m[1]) * 60 + Number(m[2] ?? 0), num(m[3]) * 60 + Number(m[4] ?? 0)]);
  take(/(\d+(?:[.,]\d+)?)\s*(?:–|-|to)\s*(\d+(?:[.,]\d+)?)\s*(?:hours?|hrs?|h)\b/gi, (m) => [num(m[1]) * 60, num(m[2]) * 60]);
  take(new RegExp(HOURS, 'gi'), (m) => { const t = num(m[1]) * 60 + Number(m[2] ?? 0); return [t, t]; });
  take(/(\d+)\s*(?:–|-|to)\s*(\d+)\s*(?:minutes?|mins?)\b/gi, (m) => [Number(m[1]), Number(m[2])]);
  take(/(\d+)\s*(?:minutes?|mins?)\b/gi, (m) => [Number(m[1]), Number(m[1])]);
  return out;
}

function findLeg(a: string, b: string): { leg: Leg; back: boolean } | undefined {
  for (const leg of LEGS) {
    const [x, y] = leg.between;
    if (x === a && y === b) return { leg, back: false };
    if (x === b && y === a) return { leg, back: true };
  }
  return undefined;
}

const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** Malpensa is 40 km from Milan, and Kansai airport 38 km from Osaka. */
const AIRPORT_KM = 50;

/** Real, but missing from Mapbox under this name. */
const MAPBOX_MISSES = new Set(['fortica fortress|hvar', 'museo de arte popular|mexico city', 'praia dos estudantes|lagos']);

export function checkFacts(input: TripInput, markdown: string, lookups: Lookups): Issue[] {
  const issues: Issue[] = [];
  const seen = new Set<string>();
  const add = (kind: Issue['kind'], stop: { day: number; text: string }, what: string) => {
    const key = `${kind}|${stop.day}|${what}`;
    if (!seen.has(key)) issues.push({ kind, day: stop.day, what, line: stop.text });
    seen.add(key);
  };

  const stops = parseStops(markdown);
  const wished = (input.desiredAttractions ?? []).map((a) => plain(a).toLowerCase());
  const requested = [input.arrival.location, ...(input.stops ?? []), input.departure.location].map(townName);
  const near = (a: string, b: string, km = SAME_TOWN_KM) => {
    if (a === b) return true;
    const [p, q] = [lookups.towns.get(a), lookups.towns.get(b)];
    // A town nobody can place proves nothing.
    return !p || !q || distanceKm(p, q) <= km;
  };

  let here = requested[0];

  // Towns a line names, in reading order, from its text and its links.
  const names = [...new Set([...requested, ...lookups.towns.keys()])];
  const spellings = [...names.map((n) => [n.toLowerCase(), n]), ...Object.entries(ALIASES).filter(([, n]) => names.includes(n))]
    .sort((a, b) => b[0].length - a[0].length);
  // A link can name the country instead of a town, which says nothing about where it is.
  const countries = [input.arrival.location, ...(input.stops ?? []), input.departure.location]
    .map((l) => townName(l.slice(l.lastIndexOf(',') + 1)));
  const townOf = (v: Venue) => (names.includes(townName(v.name)) ? townName(v.name) : townName(v.city));
  const townsIn = (stop: Stop): string[] => {
    // What follows the dash is advice ("save this for Tallinn"), and a link's
    // own words mislead: "Nguyễn Huệ" isn't Hue.
    const head = plain(stop.text.split(' — ')[0]);
    let text = head.toLowerCase();
    const found: [number, string][] = [];
    for (const v of stop.venues) {
      const label = plain(v.label).toLowerCase();
      const at = text.indexOf(label);
      if (at < 0) continue;
      if (!countries.includes(townOf(v))) found.push([at, townOf(v)]);
      text = text.replace(label, '#'.repeat(label.length));
    }
    for (const [spelling, town] of spellings) {
      const re = new RegExp(`(?<![\\p{L}])${spelling.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'gu');
      text = text.replace(re, (hit, at: number) => { found.push([at, town]); return '#'.repeat(hit.length); });
    }
    found.sort((a, b) => a[0] - b[0]);
    const inOrder = found.map(([, t]) => t).filter((t, k, all) => t !== all[k - 1]);
    // "Train to Porto from Lisbon" names the towns the other way round.
    const reversed = inOrder.length === 2 && /\bto\b.*\bfrom\b/i.test(head) && !/→|\bfrom\b.*\bto\b/i.test(head);
    if (reversed) return inOrder.reverse();
    // "Train back to Ollantaytambo, then van to Cusco" starts wherever the traveler is.
    const onlyTo = found.length > 0 && /\bto (the )?$/i.test(head.slice(0, found[0][0]));
    return onlyTo && inOrder[0] !== here ? [here, ...inOrder] : inOrder;
  };

  const visited = new Set([here]);
  const sights = new Map<string, number>();
  let leftAirport = false;
  /** Where a jump without a journey started, so that jumping back isn't counted as well. */
  let jumpedFrom: string | undefined;

  stops.forEach((stop, i) => {
    const next = stops[i + 1]?.day === stop.day ? stops[i + 1] : undefined;
    const prev = stops[i - 1]?.day === stop.day ? stops[i - 1] : undefined;
    const meal = MEAL.test(stop.text);
    const modes = modesOf(stop.text);
    const travels = !meal && !WAITING.test(stop.text) && (modes.length > 0 || TRAVEL.test(stop.text));
    // Mapbox files Hoi An's restaurants under Da Nang, so the spot itself counts too.
    const isHere = (v: Venue) => {
      const at = lookups.towns.get(here);
      return countries.includes(townOf(v)) || near(townOf(v), here, AIRPORT.test(v.name) ? SAME_AREA_KM : SAME_TOWN_KM) || (at && lookups.spots?.get(venueKey(v))?.some((p) => distanceKm(p, at) <= SAME_TOWN_KM));
    };
    const named = townsIn(stop);

    // --- Order of the day
    if (prev && stop.minutes < prev.minutes && !(prev.minutes >= 20 * 60 && stop.minutes < 5 * 60)) {
      add('impossible day', stop, `${clock(stop.minutes)} comes after ${clock(prev.minutes)}`);
    }
    if (stop.day === 1) {
      const airport = AIRPORT.test(stop.text);
      if (airport && leftAirport && modes[0] !== 'fly') add('impossible day', stop, 'at the arrival airport again after leaving it');
      if (!airport || /→/.test(stop.text)) leftAirport = true;
      const earliest = { morning: 0, afternoon: 12 * 60, night: 18 * 60 }[input.arrival.time ?? 'morning'];
      if (!prev && stop.minutes < earliest && stop.minutes >= 5 * 60) add('impossible day', stop, `starts before the ${input.arrival.time} arrival`);
    }

    // --- Journeys
    const origin = named[0];
    const dest = named[named.length - 1];
    if (travels && dest) {
      const direct = named.length > 1;
      if (direct && !near(origin, here, modes.includes('fly') ? SAME_AREA_KM : SAME_TOWN_KM) && !near(dest, here)
        && (jumpedFrom === undefined || !near(origin, jumpedFrom))) {
        add('impossible day', stop, `leaves from ${origin}, but the traveler is in ${here}`);
      }
      const from = direct ? origin : here;
      const hop = findLeg(from, dest);
      const arriving = /^\W*arriv/i.test(stop.text);
      jumpedFrom = undefined;
      if (hop && !arriving && modes.length > 0 && !TO_STATION.test(stop.text)) {
        const { leg, back } = hop;
        const known = modes.filter((m) => leg.modes[m]);
        const label = `${from} to ${dest}`;
        if (known.length === 0) {
          add('wrong time', stop, `no ${modes.join(' or ')} runs from ${label}`);
        } else {
          const min = Math.min(...known.map((m) => leg.modes[m]![0]));
          const max = Math.max(...known.map((m) => leg.modes[m]![1]));
          const inParts = /\b(connection|change|then)\b/i.test(stop.text);
          // The longest time on the line is the journey; shorter ones are transfers and buffers.
          const [lo, hi] = (/door[- ]to[- ]door/i.test(stop.text) ? [] : durations(stop.text)).sort((a, b) => b[1] - a[1])[0] ?? [];
          if (lo !== undefined && hi !== undefined && ((hi < min * 0.85 && !inParts) || lo > max * 1.15)) {
            add('wrong time', stop, `says ${lo === hi ? lo : `${lo}–${hi}`} min for ${label}; it takes ${min}–${max}`);
          }
          const gap = next ? next.minutes - stop.minutes : undefined;
          if (gap !== undefined && gap >= 0 && gap < min * 0.85 && !/\bon ?(board|(the )?(train|bus|ferry))\b/i.test(next!.text) && !townsIn(next!).includes(from)) {
            add('impossible day', stop, `${gap} min between leaving ${from} and the next stop; ${label} takes at least ${min}`);
          }
          const { departures } = leg;
          if (departures && known.length === 1 && known[0] === departures.mode && !inParts && !/\bvia\b/i.test(stop.text)) {
            const times = back ? departures.back : departures.out;
            if (!times.some((t) => Math.abs(toMinutes(t) - stop.minutes) <= DEPARTURE_SLACK_MIN)) {
              add('wrong time', stop, `no direct ${departures.mode} at ${clock(stop.minutes)}; they leave at ${times.join(', ')}`);
            }
          }
        }
      }
      here = dest;
    } else {
      const away = stop.venues.filter((v) => !isHere(v)).map(townOf);
      for (const town of away) {
        if (jumpedFrom === undefined || !near(town, jumpedFrom)) add('impossible day', stop, `in ${town} without a journey from ${here}`);
      }
      // One of two lunch options in another town doesn't move the traveler.
      if (away.length > 0 && away.length === stop.venues.length) {
        const to = away[away.length - 1];
        jumpedFrom = jumpedFrom !== undefined && near(to, jumpedFrom) ? undefined : here;
        here = to;
      }
    }
    for (const t of [...named, here]) visited.add(t);

    // --- Repeats: the same sight on two different lines. Meals and transport hubs may come back.
    if (!meal && !travels) {
      for (const v of stop.venues) {
        if (HUB.test(v.name) || names.includes(townName(v.name)) || /check[- ]in|drop bag/i.test(stop.text)) continue;
        const key = venueKey(v);
        const first = sights.get(key);
        if (first !== undefined && first !== stop.day) add('repeated sight', stop, `${v.name} again, already on day ${first}`);
        else sights.set(key, stop.day);
      }
    }

    // --- Closed on that date
    const date = new Date(`${input.arrival.date}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + stop.day - 1);
    const iso = date.toISOString().slice(0, 10);
    for (const c of CLOSURES) {
      const hit = stop.venues.find((v) => c.place.test(v.name));
      const outside = /\b(outside|exterior|facade|façade|courtyards?|pyramid|past|closed|skip)\b/i.test(stop.text);
      if (hit && !outside && (c.weekdays?.includes(date.getUTCDay()) || (c.until && iso <= c.until))) {
        add('wrong time', stop, `${hit.name} is closed on ${iso}`);
      }
    }

    // --- Venues that only exist somewhere else
    for (const v of stop.venues) {
      const asked = wished.some((w) => plain(v.name).toLowerCase().includes(w) || w.includes(plain(v.name).toLowerCase()));
      if (!asked && !/^your /i.test(v.name) && !LEGS.some((l) => l.between.includes(townName(v.name))) && !countries.includes(townName(v.city)) && !MAPBOX_MISSES.has(venueKey(v)) && lookups.venues.get(venueKey(v)) === 'elsewhere') add('wrong town', stop, `${v.name} is not in ${v.city}`);
    }
  });

  const last = stops[stops.length - 1];
  if (last) {
    for (const wish of wishesLeftOut(input.desiredAttractions, stops.map((s) => s.text))) add('left out', last, `${wish} was asked for`);
    if (!near(here, requested[requested.length - 1], AIRPORT.test(last.text) ? AIRPORT_KM : SAME_TOWN_KM)) {
      add('impossible day', last, `ends in ${here}, not ${requested[requested.length - 1]}`);
    }
    for (const town of requested) {
      if (![...visited].some((v) => v === town || (lookups.towns.has(v) && lookups.towns.has(town) && near(v, town, SAME_AREA_KM)))) add('impossible day', last, `never goes to ${town}`);
    }
  }
  return issues;
}
