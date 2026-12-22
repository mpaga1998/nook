/**
 * Finds the places in a planned day that don't seem to exist. Only in the
 * launch cities, where two sources can be asked: open place data first, then
 * Mapbox. One of them alone misses too many real places to be believed.
 */
import type { CommunityPinsContext } from './communityPins.js';
import { isOpenPlace, namesOf, openPlacesAt } from './openPlaces.js';
import { nameMatch, type LatLng } from './placeMatch.js';
import type { PlacesContext } from './placesContext.js';
import { isInTown } from './placeSearch.js';
import type { Positions, Problem } from './tripChecks.js';
import type { MealItem, StopKind, TripDay, TripItem } from './tripPlan.js';
import type { TripInput } from './types.js';

/** An activity is often described rather than named ("Sunset walk by the river"). */
const CHECKED: StopKind[] = ['sight', 'nightlife', 'stay'];
/** All of the name's words, somewhere in what the traveler wrote. */
const ALL_WORDS = 0.8;

/** "Praça do Comércio & Arco da Rua Augusta", "Hamburger Bahnhof – Nationalgalerie": one real half is enough. */
const parts = (name: string) => [name, ...name.split(/\s+(?:&|and|[-–—/|])\s+/i)].flatMap(namesOf);

export function placeChecker(
  input: TripInput,
  { pins, places }: { pins?: CommunityPinsContext; places?: PlacesContext } = {},
  inTown: (name: string, town: LatLng) => Promise<boolean> = isInTown,
) {
  const listed = [
    ...(pins?.pins ?? []),
    ...(places?.byLocation ?? []).flatMap((l) => [...l.restaurants, ...l.cafes]),
  ].map((p) => p.name.trim().toLowerCase());
  const wishes = [...(input.desiredAttractions ?? []), input.notes ?? ''].join(' ');
  const answers = new Map<string, Promise<boolean>>();

  const lookUp = async (name: string, town: LatLng): Promise<boolean> => {
    const known = await openPlacesAt(town);
    if (!known || listed.includes(name.toLowerCase()) || nameMatch(name, wishes) >= ALL_WORDS) return true;
    const names = [...new Set(parts(name))];
    if (names.length === 0 || names.some((n) => isOpenPlace(known, n))) return true;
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
