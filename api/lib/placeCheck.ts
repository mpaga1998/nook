/**
 * Finds the places in a planned day that don't seem to exist. Only in the
 * launch cities, where two sources can be asked: open place data first, then
 * Mapbox. One of them alone misses too many real places to be believed.
 */
import type { CommunityPinsContext } from './communityPins.js';
import { isOpenPlace, namesOf, openPlacesAt, type OpenCity } from './openPlaces.js';
import { distanceKm, nameMatch, type LatLng } from './placeMatch.js';
import type { PlacesContext } from './placesContext.js';
import { isInTown } from './placeSearch.js';
import type { Positions, Problem } from './tripChecks.js';
import type { MealItem, StopKind, TripDay, TripItem } from './tripPlan.js';
import type { TripInput } from './types.js';

/** An activity is often described rather than named ("Sunset walk by the river"). */
const CHECKED: StopKind[] = ['sight', 'nightlife', 'stay'];
/** All of the name's words, somewhere in what the traveler wrote. */
const ALL_WORDS = 0.8;

/** The planner adds these to the real name: "Töölönlahti Bay", "Karen Blixen Museum gardens". */
const LAST_WORD = /\s+(bay|quay|gardens?|riverside|waterfront|promenade|viewpoint|area|district|neighbou?rhood)$/i;
/** Our lists reach this far from the town they are for. */
const LISTED_KM = 25;

/** "Praça do Comércio & Arco da Rua Augusta", "Hamburger Bahnhof – Nationalgalerie": one real half is enough. */
const parts = (name: string) => [name, name.replace(LAST_WORD, ''), ...name.split(/\s+(?:&|and|[-–—/|])\s+/i)].flatMap(namesOf);

/** "Java House Yaya Centre": a chain and the mall it is in. */
function isBranch(city: OpenCity, name: string): boolean {
  const words = name.split(/\s+/);
  for (let i = 2; i <= words.length - 2; i++) {
    if (isOpenPlace(city, words.slice(0, i).join(' ')) && isOpenPlace(city, words.slice(i).join(' '))) return true;
  }
  return false;
}

export function placeChecker(
  input: TripInput,
  { pins, places }: { pins?: CommunityPinsContext; places?: PlacesContext } = {},
  inTown: (name: string, town: LatLng) => Promise<boolean> = isInTown,
) {
  const listed: { name: string; at?: LatLng }[] = [
    ...(pins?.pins ?? []).map((p) => ({ name: p.name, at: p })),
    ...(places?.byLocation ?? []).flatMap((l) => [...l.restaurants, ...l.cafes].map((p) => ({ name: p.name, at: places?.geocodedCoords.get(l.location) }))),
  ];
  /** Its own town counts: the model once put a bar from Seville's list in Lisbon. */
  const isListed = (name: string, town: LatLng) =>
    listed.some((l) => l.at && l.name.trim().toLowerCase() === name.toLowerCase() && distanceKm(l.at, town) <= LISTED_KM);
  const wishes = [...(input.desiredAttractions ?? []), input.notes ?? ''].join(' ');
  const answers = new Map<string, Promise<boolean>>();

  const lookUp = async (name: string, town: LatLng): Promise<boolean> => {
    const known = await openPlacesAt(town);
    if (!known || isListed(name, town) || nameMatch(name, wishes) >= ALL_WORDS) return true;
    const names = [...new Set(parts(name))];
    if (names.length === 0 || names.some((n) => isOpenPlace(known, n)) || isBranch(known, name)) return true;
    return (await Promise.all(names.map((n) => inTown(n, town)))).some(Boolean);
  };

  /** True as well when we can't tell. */
  const exists = (name: string, town: string, at: Positions): Promise<boolean> => {
    const point = at.get(town);
    if (!point) return Promise.resolve(true);
    const key = `${town}|${name}`.toLowerCase();
    if (!answers.has(key)) answers.set(key, lookUp(name, point));
    return answers.get(key)!;
  };

  const missing = (name: string, town: string): Problem => ({
    fix: `"${name}" can't be found in ${town}. Put a real place there instead, by its exact name`,
    say: `We couldn't find ${name} on the map, so check that it exists before you go.`,
  });

  /** A meal keeps the one of its two places that is real. */
  const checkMeal = async (meal: MealItem, at: Positions): Promise<{ item: TripItem; problem?: Problem }> => {
    const { pick, second, town } = meal;
    const [pickIsReal, secondIsReal] = await Promise.all([pick, second].map((c) => (c ? exists(c.name, town, at) : false)));
    if (!pickIsReal && second && secondIsReal) return { item: { ...meal, pick: second, second: undefined } };
    return { item: secondIsReal ? meal : { ...meal, second: undefined }, problem: pickIsReal ? undefined : missing(pick.name, town) };
  };

  return async (day: TripDay, at: Positions): Promise<{ day: TripDay; problems: Problem[] }> => {
    const checked = await Promise.all(day.items.map(async (item): Promise<{ item: TripItem; problem?: Problem }> => {
      if (item.type === 'meal') return checkMeal(item, at);
      if (item.type !== 'stop' || !CHECKED.includes(item.kind) || (await exists(item.name, item.town, at))) return { item };
      return { item, problem: missing(item.name, item.town) };
    }));
    return { day: { ...day, items: checked.map((c) => c.item) }, problems: checked.flatMap((c) => c.problem ?? []) };
  };
}
