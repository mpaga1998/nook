/**
 * Knows the names of the real places in the launch cities, from Overture Maps,
 * so that the planner's suggestions can be checked. The files come from
 * scripts/build-open-places.py; sources and licences: data/open-places/NOTICE.md.
 *
 * Names only. Their positions were tried too: for one place in ten the entry
 * that fits the name is a branch or a namesake somewhere else.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { logger } from './log.js';
import { distanceKm, keyWords, nameMatch, type LatLng } from './placeMatch.js';

/** Keep the same as CITIES in scripts/build-open-places.py. */
const CITIES: Record<string, LatLng> = {
  lisbon: { lat: 38.716, lng: -9.142 }, milan: { lat: 45.4642, lng: 9.19 }, innsbruck: { lat: 47.2692, lng: 11.4041 },
  berlin: { lat: 52.52, lng: 13.405 }, belgrade: { lat: 44.815, lng: 20.46 }, rotterdam: { lat: 51.9225, lng: 4.4792 },
  helsinki: { lat: 60.1699, lng: 24.9384 }, nairobi: { lat: -1.286, lng: 36.82 },
};
/** The files reach 15 km out, so suburbs this close to the centre are well inside them. */
const SAME_CITY_KM = 10;
/** All the words of the name, and at most two others. */
const MIN_MATCH = 0.9;

export interface OpenCity {
  /** One place per line: "name|other name". */
  names: string[];
  /** The same in lower case without accents, as one text: searching it takes about a millisecond. */
  text: string;
  /** Where each line starts in `text`. */
  starts: number[];
}

export function openCity(list: string): OpenCity {
  const text = list.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return { names: list.split('\n'), text, starts };
}

async function load(id: string): Promise<OpenCity | null> {
  try {
    const file = await readFile(join(process.cwd(), 'data', 'open-places', `${id}.txt.gz`));
    return openCity((await promisify(gunzip)(file)).toString('utf8'));
  } catch (error) {
    logger.error({ city: id, err: error instanceof Error ? error.message : error }, 'OPEN_PLACES: could not read the file');
    return null;
  }
}

const loaded = new Map<string, Promise<OpenCity | null>>();

/** The places of the launch city at this point, or null anywhere else. */
export async function openPlacesAt(point: LatLng): Promise<OpenCity | null> {
  const id = Object.keys(CITIES).find((c) => distanceKm(CITIES[c], point) <= SAME_CITY_KM);
  if (!id) return null;
  if (!loaded.has(id)) loaded.set(id, load(id));
  return loaded.get(id)!;
}

/** "Kubuswoningen (Cube Houses)" goes by either name. */
export const namesOf = (name: string): string[] =>
  [...new Set([name, ...name.split(/[()]/)].map((n) => n.trim()))].filter((n) => keyWords(n).length > 0);

/** Whether the city has a place with this name. "No" is not proof: about one real place in seven is missing. */
export function isOpenPlace(city: OpenCity, name: string): boolean {
  return namesOf(name).some((wanted) => {
    // The longest word is the rarest one. Without its ending, "Kalenić" also finds "Kalenića".
    const [word] = keyWords(wanted).sort((a, b) => b.length - a.length);
    const stem = word.slice(0, Math.max(4, word.length - 2));
    let line = 0;
    for (let i = city.text.indexOf(stem); i !== -1; i = city.text.indexOf(stem, city.starts[line] ?? city.text.length)) {
      while (line < city.starts.length && city.starts[line] <= i) line++;
      if (city.names[line - 1].split('|').some((n) => nameMatch(wanted, n) >= MIN_MATCH)) return true;
    }
    return false;
  });
}
