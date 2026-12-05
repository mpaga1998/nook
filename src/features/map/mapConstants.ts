// Shared primitives pulled out of MapView so the split components can import
// them without creating a circular dependency through MapView.

import type { PinCategory } from "../pins/pinTypes";
import { PIN_CATEGORIES, categoryEmoji } from "../pins/categories";

export const DEFAULT_CENTER = { lng: -9.142685, lat: 38.736946 }; // Lisbon
export const DEFAULT_ZOOM = 12;
export const MOBILE_BREAKPOINT = 768;

export const CATEGORIES: { value: PinCategory; label: string }[] = PIN_CATEGORIES.map(({ value, label }) => ({ value, label }));

export { categoryEmoji };



/** Bookmarks needed for a pin to pass the "Saved by travelers" filter. */
export const SAVED_BY_MANY_MIN = 1;

export function isSavedByMany(pin: { bookmarkCount: number }): boolean {
  return pin.bookmarkCount >= SAVED_BY_MANY_MIN;
}

export type MapType = "travelers" | "hostels" | "my_map";
