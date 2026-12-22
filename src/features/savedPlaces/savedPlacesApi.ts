import { supabase, getAuthUser } from '../../lib/supabaseClient';
import type { Tables } from '../../lib/dbRows';
import type { Pin } from '../pins/pinTypes';
import { placeTypeToCategory } from '../pins/categories';

// ── Types ─────────────────────────────────────────────────────────────────────

export type SavedPlaceSource =
  | 'manual'
  | 'tiktok'
  | 'pinterest'
  | 'instagram'
  | 'community_pin'
  | 'itinerary';

export interface SavedPlace {
  id: string;
  userId: string;
  pinId?: string | null;
  title: string;
  note?: string | null;
  category?: string | null;
  lat: number;
  lng: number;
  city?: string | null;
  country?: string | null;
  source: SavedPlaceSource;
  sourceUrl?: string | null;
  sourceAuthor?: string | null;
  visited: boolean;
  createdAt: string;
  /** Batch 10: the trip list this place is in, if any. */
  listId: string | null;
}

export interface AddSavedPlaceInput {
  title: string;
  lat: number;
  lng: number;
  category?: string;
  note?: string;
  city?: string;
  country?: string;
  source: SavedPlaceSource;
  sourceUrl?: string;
  sourceAuthor?: string;
  pinId?: string;
  listId?: string | null;
}

export interface SavedPlacePatch {
  title?: string;
  note?: string;
  visited?: boolean;
  category?: string;
  listId?: string | null;
  /** The public pin this place was published as. */
  pinId?: string;
}

// ── Internal row type ─────────────────────────────────────────────────────────

type DbRow = Tables<'saved_places'>;

const SOURCES: readonly SavedPlaceSource[] = [
  'manual', 'tiktok', 'pinterest', 'instagram', 'community_pin', 'itinerary',
];

/** saved_places.source is text in the DB; anything unknown reads as 'manual'. */
function toSource(raw: string): SavedPlaceSource {
  return (SOURCES as readonly string[]).includes(raw) ? (raw as SavedPlaceSource) : 'manual';
}

function toSavedPlace(row: DbRow): SavedPlace {
  return {
    id: row.id,
    userId: row.user_id,
    pinId: row.pin_id,
    title: row.title,
    note: row.note,
    category: row.category ? placeTypeToCategory(row.category) : null,
    lat: row.lat,
    lng: row.lng,
    city: row.city,
    country: row.country,
    source: toSource(row.source),
    sourceUrl: row.source_url,
    sourceAuthor: row.source_author,
    visited: row.visited,
    createdAt: row.created_at,
    listId: row.list_id ?? null,
  };
}

// ── API functions ─────────────────────────────────────────────────────────────

export async function listSavedPlaces(opts?: { visited?: boolean }): Promise<SavedPlace[]> {
  let query = supabase
    .from('saved_places')
    .select('*')
    .order('created_at', { ascending: false });

  if (opts?.visited !== undefined) {
    query = query.eq('visited', opts.visited);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data.map(toSavedPlace);
}

/**
 * Returns the number of saved places for the current user. Returns 0 for
 * unauthenticated callers and on any failure — defensive, same pattern as
 * notificationsApi.countUnread (we'd rather hide a stale badge than show a
 * wrong count).
 */
export async function countSavedPlaces(): Promise<number> {
  const { data: userData } = await getAuthUser();
  if (!userData.user) return 0;

  const { count, error } = await supabase
    .from('saved_places')
    .select('id', { count: 'exact', head: true });

  if (error) {
    console.warn('[savedPlaces] count failed:', error.message);
    return 0;
  }
  return count ?? 0;
}

export async function addSavedPlace(input: AddSavedPlaceInput): Promise<SavedPlace> {
  const [place] = await addSavedPlaces([input]);
  return place;
}

/** Saves several places in one request: either all of them are saved or none. */
export async function addSavedPlaces(inputs: AddSavedPlaceInput[]): Promise<SavedPlace[]> {
  const { data: auth } = await getAuthUser();
  const user = auth.user;
  if (!user) throw new Error('Not authenticated');

  const { data, error } = await supabase
    .from('saved_places')
    .insert(inputs.map((input) => ({
      user_id: user.id,
      pin_id: input.pinId ?? null,
      title: input.title,
      note: input.note ?? null,
      category: input.category ?? null,
      lat: input.lat,
      lng: input.lng,
      city: input.city ?? null,
      country: input.country ?? null,
      source: input.source,
      source_url: input.sourceUrl ?? null,
      source_author: input.sourceAuthor ?? null,
      list_id: input.listId ?? null,
    })))
    .select();

  if (error) throw error;
  return data.map(toSavedPlace);
}

export async function updateSavedPlace(
  id: string,
  patch: SavedPlacePatch
): Promise<void> {
  const dbPatch: Record<string, unknown> = {};
  if (patch.title !== undefined) dbPatch.title = patch.title;
  if (patch.note !== undefined) dbPatch.note = patch.note;
  if (patch.visited !== undefined) dbPatch.visited = patch.visited;
  if (patch.category !== undefined) dbPatch.category = patch.category;
  if (patch.listId !== undefined) dbPatch.list_id = patch.listId;
  if (patch.pinId !== undefined) dbPatch.pin_id = patch.pinId;

  const { error } = await supabase.from('saved_places').update(dbPatch).eq('id', id);
  if (error) throw error;
}

export async function deleteSavedPlace(id: string): Promise<void> {
  const { error } = await supabase.from('saved_places').delete().eq('id', id);
  if (error) throw error;
}

/** Shortcut: save a public community pin to the user's personal map. */
export async function saveCommunityPin(pin: Pin): Promise<SavedPlace> {
  return addSavedPlace({
    title: pin.title,
    lat: pin.lat,
    lng: pin.lng,
    category: pin.category,
    source: 'community_pin',
    pinId: pin.id,
  });
}
