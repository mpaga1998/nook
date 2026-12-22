import type { PinCategory } from "./pinTypes";

/**
 * The one list of pin categories: value (stored in pins.category, checked by
 * the pins_category_check constraint), label and emoji. Map marks, filters,
 * forms and lists all read from here, so a new category is one line.
 */
export const PIN_CATEGORIES: { value: PinCategory; label: string; emoji: string }[] = [
  { value: "food", label: "Food", emoji: "🍽️" },
  { value: "cafe", label: "Café", emoji: "☕" },
  { value: "nightlife", label: "Nightlife", emoji: "🍻" },
  { value: "sight", label: "Sight", emoji: "📸" },
  { value: "viewpoint", label: "Viewpoint", emoji: "🌄" },
  { value: "nature", label: "Nature", emoji: "🌿" },
  { value: "beach", label: "Beach", emoji: "🏖️" },
  { value: "shop", label: "Shop", emoji: "🛍️" },
  { value: "stay", label: "Stay", emoji: "🛏️" },
  { value: "other", label: "Other", emoji: "📍" },
];

const BY_VALUE = new Map(PIN_CATEGORIES.map((c) => [c.value as string, c]));

export function isPinCategory(raw: string | null | undefined): raw is PinCategory {
  return !!raw && BY_VALUE.has(raw);
}

/** Unknown or missing categories read as "other". */
export function toPinCategory(raw: string | null | undefined): PinCategory {
  return isPinCategory(raw) ? raw : "other";
}

/**
 * Category for a place that came out of a social import or a trip, where the
 * extractor uses its own words ("accommodation", "transport").
 */
export function placeTypeToCategory(raw: string | null | undefined): PinCategory {
  return raw === "accommodation" ? "stay" : toPinCategory(raw);
}

export function categoryEmoji(cat: string | null | undefined): string {
  return BY_VALUE.get(toPinCategory(cat))!.emoji;
}

export function categoryLabel(cat: string | null | undefined): string {
  return BY_VALUE.get(toPinCategory(cat))!.label;
}
