// Keep in sync with PIN_CATEGORIES in ./categories.ts and the
// pins_category_check constraint.
export type PinCategory =
  | "food"
  | "cafe"
  | "nightlife"
  | "sight"
  | "viewpoint"
  | "nature"
  | "beach"
  | "shop"
  | "stay"
  | "other";

export type Pin = {
  id: string;
  title: string;
  description: string;
  category: PinCategory;
  lat: number;
  lng: number;
  createdByLabel: string;
  createdByType: "traveler" | "hostel";
  createdById: string; // User ID of the creator
  createdByAge: number | null; // Age of the creator
  // 5.1: handle used to link the author label to /u/:handle. Null when the
  // creator hasn't picked a handle yet — the popup falls back to a plain
  // (non-clickable) label in that case.
  createdByHandle: string | null;
  likesCount: number;
  dislikesCount: number;
  bookmarkCount: number;
  reportCount: number;
  // 5.5: cached comment count maintained by triggers on pin_comments.
  commentCount: number;
  tips?: string[];
  imageUrls?: string[];
  // Attribution for the photo (e.g. Wikimedia Commons author + licence),
  // shown as a small line under the photo in the popup.
  photoCredit?: string | null;
  /** Street address or how to find it, written by the author. */
  address?: string | null;
  /** When to go ("Sunset", "Weekday mornings"), written by the author. */
  bestTime?: string | null;
  createdAt: string;
  // A1: attribution for pins created from social imports (B0.1 legal guardrail).
  // Null/absent for organic pins.
  sourceUrl?: string | null;
  sourceAuthor?: string | null;
  sourcePlatform?: string | null;
};