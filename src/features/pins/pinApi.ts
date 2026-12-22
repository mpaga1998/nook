import type { Pin, PinCategory } from "./pinTypes";
import { supabase, getAuthUser } from "../../lib/supabaseClient";
import { toUserRole, type Tables } from "../../lib/dbRows";
import { toPinCategory } from "./categories";

type DbPinRow = Pick<
  Tables<'pins'>,
  | 'id' | 'title' | 'description' | 'category' | 'lat' | 'lng' | 'created_at'
  | 'created_by' | 'bookmark_count' | 'report_count' | 'comment_count' | 'tips'
  | 'image_urls' | 'photo_credit' | 'source_url' | 'source_author' | 'source_platform'
  | 'address' | 'best_time'
> & {
  profiles: Pick<Tables<'profiles'>, 'id' | 'username' | 'role' | 'hostel_name' | 'age' | 'handle'> | null;
  // The view embeds as an array (one row per pin at most).
  reaction_counts: Pick<Tables<'pin_reaction_counts'>, 'likes_count' | 'dislikes_count'>[] | null;
};

function safeCategory(raw: string): PinCategory {
  return toPinCategory(raw);
}

export type PinBounds = {
  west: number;
  south: number;
  east: number;
  north: number;
};

export type PinFilters = {
  bounds?: PinBounds;
  /** Filter to a single category. Omit or pass undefined for all categories. */
  category?: PinCategory;
  /**
   * Filter by creator type (traveler | hostel). Omit for both.
   * Implemented via profiles.role with an INNER join so the parent row is
   * excluded when the profile doesn't match — safe because every pin requires
   * an authenticated user who has a profile row.
   */
  creatorType?: "traveler" | "hostel";
  // NOTE: ageRanges is intentionally absent. Age comes from profiles.age (kept in sync with dob by a DB trigger; dob itself is private)
  // in the mapping layer — there is no created_by_age column in the database.
  // Age filtering stays in the client-side useMemo inside useMapPins.
};

// Base SELECT for queries without a creatorType filter (LEFT JOIN on profiles
// so pins with no profile are still returned — defensive).
const SELECT_DEFAULT = `
  id, title, description, category, lat, lng, created_at, created_by, bookmark_count,
  report_count, comment_count, tips, image_urls, photo_credit, source_url, source_author, source_platform,
  address, best_time,
  profiles:created_by (id, username, role, hostel_name, age, handle),
  reaction_counts:pin_reaction_counts (likes_count, dislikes_count)
`;

// When filtering by role we need an INNER JOIN so PostgREST uses the
// profiles.role filter to exclude parent rows, not just the embedded result.
const SELECT_INNER = `
  id, title, description, category, lat, lng, created_at, created_by, bookmark_count,
  report_count, comment_count, tips, image_urls, photo_credit, source_url, source_author, source_platform,
  address, best_time,
  profiles:created_by!inner (id, username, role, hostel_name, age, handle),
  reaction_counts:pin_reaction_counts (likes_count, dislikes_count)
`;

export async function listPins(opts: PinFilters = {}): Promise<{ pins: Pin[]; limitReached: boolean }> {
  const { bounds, category, creatorType } = opts;

  // Resolve the current user so the author can still see their own hidden pin.
  // Failures (unauthenticated, network) fall back to filtering hidden pins for everyone.
  const { data: authData } = await getAuthUser();
  const currentUserId = authData?.user?.id ?? null;

  let query = supabase
    .from("pins")
    .select(creatorType ? SELECT_INNER : SELECT_DEFAULT)
    .order("created_at", { ascending: false })
    .limit(500);

  // Hidden-pin filter: show pin if it is not hidden, OR if the viewer is the author.
  if (currentUserId) {
    query = query.or(`is_hidden.eq.false,created_by.eq.${currentUserId}`);
  } else {
    query = query.eq("is_hidden", false);
  }

  if (bounds) {
    query = query
      .gte("lat", bounds.south)
      .lte("lat", bounds.north)
      .gte("lng", bounds.west)
      .lte("lng", bounds.east);
  }

  if (category) {
    query = query.eq("category", category);
  }

  if (creatorType) {
    query = query.eq("profiles.role", creatorType);
  }

  const { data, error } = await query;

  if (error) throw error;

  const rows: DbPinRow[] = data ?? [];
  const limitReached = rows.length === 500;

  const mapped = rows.map((row) => {
    const counts = row.reaction_counts?.[0] ?? null;

    return {
      id: row.id,
      title: row.title,
      description: row.description ?? "",
      category: safeCategory(row.category),
      lat: row.lat,
      lng: row.lng,
      createdAt: row.created_at,
      createdById: row.created_by,
      tips: row.tips ?? [],
      imageUrls: row.image_urls ?? [],
      photoCredit: row.photo_credit ?? null,
      address: row.address ?? null,
      bestTime: row.best_time ?? null,
      sourceUrl: row.source_url ?? null,
      sourceAuthor: row.source_author ?? null,
      sourcePlatform: row.source_platform ?? null,
      createdByType: toUserRole(row.profiles?.role),
      createdByLabel:
        row.profiles?.role === "hostel"
          ? row.profiles?.hostel_name ?? "Hostel"
          : row.profiles?.username ?? "Traveler",
      createdByAge: row.profiles?.age ?? null,
      createdByHandle: row.profiles?.handle ?? null,

      // ✅ now works
      likesCount: counts?.likes_count ?? 0,
      dislikesCount: counts?.dislikes_count ?? 0,
      bookmarkCount: row.bookmark_count ?? 0,
      reportCount: row.report_count ?? 0,
      commentCount: row.comment_count ?? 0,
    };
  });

  return { pins: mapped, limitReached };
}

export async function uploadPinImage(file: File): Promise<string> {
  const { data: userData } = await getAuthUser();
  const user = userData.user;
  if (!user) throw new Error("Not authenticated");

  const fileExt = file.name.split(".").pop();
  const filePath = `${user.id}/${Date.now()}.${fileExt}`;

  const { error } = await supabase.storage
    .from("pin-images")
    .upload(filePath, file);

  if (error) throw error;

  const { data } = supabase.storage
    .from("pin-images")
    .getPublicUrl(filePath);

  return data.publicUrl;
}

/** Publishes a pin and returns its id. */
export async function createPin(input: {
  title: string;
  description: string;
  category: PinCategory;
  tips?: string[];
  imageUrls?: string[];
  lat: number;
  lng: number;
  address?: string;
  bestTime?: string;
  /** A1: attribution when the pin comes from a social import (B0.1 guardrail). */
  sourceUrl?: string;
  sourceAuthor?: string;
  sourcePlatform?: 'tiktok' | 'pinterest' | 'instagram';
}): Promise<string> {
  const { data: userData, error: userErr } = await getAuthUser();
  if (userErr) throw userErr;

  const user = userData.user;
  if (!user) throw new Error("Not authenticated");

  const { data, error } = await supabase.from("pins").insert({
    created_by: user.id,
    title: input.title,
    description: input.description,
    category: input.category,
    tips: input.tips ?? [],
    image_urls: input.imageUrls ?? [],
    lat: input.lat,
    lng: input.lng,
    source_url: input.sourceUrl ?? null,
    source_author: input.sourceAuthor ?? null,
    source_platform: input.sourcePlatform ?? null,
    address: input.address?.trim() || null,
    best_time: input.bestTime?.trim() || null,
  }).select("id").single();

  if (error) {
    console.error("createPin failed:", error);
    throw error;
  }
  return data.id;
}

/**
 * Edit your own pin. RLS (pins_update_own) limits this to the author, and
 * trg_pins_guard keeps the author, counters and visibility unchanged.
 */
export async function updatePin(
  pinId: string,
  patch: {
    title: string;
    description: string;
    category: PinCategory;
    tips: string[];
    imageUrls: string[];
    address?: string;
    bestTime?: string;
  }
): Promise<void> {
  const { data, error } = await supabase
    .from("pins")
    .update({
      title: patch.title,
      description: patch.description,
      category: patch.category,
      tips: patch.tips,
      image_urls: patch.imageUrls,
      address: patch.address?.trim() || null,
      best_time: patch.bestTime?.trim() || null,
    })
    .eq("id", pinId)
    .select("id");
  if (error) throw error;
  // RLS turns an update of someone else's pin into "0 rows", not an error.
  if (!data || data.length === 0) throw new Error("You can only edit your own pins.");
}

/**
 * ✅ Replaces old toggleLike.
 * Each user can have only 1 reaction per pin (like OR dislike).
 * - click same -> remove
 * - click other -> switch
 */
export type ReactionKind = "like" | "dislike";

/** What a toggle changed: the viewer's reaction before and after. */
export type ReactionChange = { previous: ReactionKind | null; next: ReactionKind | null };

export async function toggleReaction(pinId: string, kind: ReactionKind): Promise<ReactionChange> {
  const { data: userData, error: userErr } = await getAuthUser();
  if (userErr) throw userErr;

  const user = userData.user;
  if (!user) throw new Error("Not authenticated");

  const { data: existing, error: selErr } = await supabase
    .from("pin_reactions")
    .select("kind")
    .eq("pin_id", pinId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (selErr) throw selErr;

  const previous = (existing?.kind as ReactionKind | undefined) ?? null;

  // Same reaction exists => toggle off
  if (previous === kind) {
    const { error } = await supabase
      .from("pin_reactions")
      .delete()
      .eq("pin_id", pinId)
      .eq("user_id", user.id);
    if (error) throw error;
    return { previous, next: null };
  }

  // Otherwise upsert (switch or create)
  const { error } = await supabase.from("pin_reactions").upsert(
    {
      pin_id: pinId,
      user_id: user.id,
      kind,
    },
    { onConflict: "pin_id,user_id" }
  );

  if (error) throw error;
  return { previous, next: kind };
}

/** A pin's counts after a reaction change, so the map can update without a refetch. */
export function applyReactionChange(pin: Pin, change: ReactionChange): Pin {
  const delta = (k: ReactionKind) => (change.next === k ? 1 : 0) - (change.previous === k ? 1 : 0);
  return {
    ...pin,
    likesCount: Math.max(0, pin.likesCount + delta("like")),
    dislikesCount: Math.max(0, pin.dislikesCount + delta("dislike")),
  };
}

export async function deletePin(pinId: string): Promise<void> {
  const { data: userData, error: userErr } = await getAuthUser();
  if (userErr) throw userErr;

  const user = userData.user;
  if (!user) throw new Error("Not authenticated");

  const { error } = await supabase
    .from("pins")
    .delete()
    .eq("id", pinId)
    .eq("created_by", user.id);

  if (error) throw error;
}

/**
 * Submit a report against a pin. The unique constraint on (pin_id, reporter_id)
 * will cause Supabase to return a 23505 error if the user has already reported
 * this pin — callers should surface that as "already reported".
 *
 * `reason` may be an empty string — the DB column is NOT NULL but there is no
 * non-empty CHECK constraint, so an empty string is valid.
 */
export async function reportPin(pinId: string, reason: string): Promise<void> {
  const { data: userData, error: userErr } = await getAuthUser();
  if (userErr) throw userErr;

  const user = userData.user;
  if (!user) throw new Error("Not authenticated");

  const { error } = await supabase
    .from("pin_reports")
    .insert({ pin_id: pinId, reporter_id: user.id, reason });

  if (error) throw error;
}
/** Where a pin is, for opening the map on it from a shared link. Null if hidden or gone. */
export async function getPinLocation(pinId: string): Promise<{ lat: number; lng: number } | null> {
  const { data, error } = await supabase
    .from("pins")
    .select("lat, lng")
    .eq("id", pinId)
    .maybeSingle();
  if (error) throw error;
  return data ? { lat: data.lat, lng: data.lng } : null;
}

/** Where some pins are, by id. Pins that are gone or hidden are left out. */
export async function getPinPoints(ids: string[]): Promise<Map<string, { lat: number; lng: number }>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase.from("pins").select("id, lat, lng").in("id", ids).eq("is_hidden", false);
  if (error) throw error;
  return new Map(data.map((p) => [p.id, { lat: p.lat, lng: p.lng }]));
}
