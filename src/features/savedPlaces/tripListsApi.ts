import { supabase } from '../../lib/supabaseClient';
import type { Tables } from '../../lib/dbRows';

/** Batch 10: named groups of saved places, e.g. "Lisbon, March". */
export interface TripList {
  id: string;
  name: string;
  createdAt: string;
}

export const MAX_LIST_NAME = 60;

function toTripList(row: Tables<'trip_lists'>): TripList {
  return { id: row.id, name: row.name, createdAt: row.created_at };
}

/** Trim and collapse spaces; null when nothing is left. */
export function cleanListName(raw: string): string | null {
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_LIST_NAME);
  return name ? name : null;
}

/** Turns database errors into something a person can act on. */
function listError(err: { code?: string; message?: string }): Error {
  if (err.code === '23505') return new Error('You already have a list with that name.');
  if (err.code === '23514' && err.message?.includes('50')) return new Error('You can have up to 50 trip lists.');
  return new Error("Couldn't save the list. Try again in a moment.");
}

export async function listTripLists(): Promise<TripList[]> {
  const { data, error } = await supabase
    .from('trip_lists')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data.map(toTripList);
}

export async function createTripList(rawName: string): Promise<TripList> {
  const name = cleanListName(rawName);
  if (!name) throw new Error('Give the list a name.');
  const { data, error } = await supabase.from('trip_lists').insert({ name }).select().single();
  if (error) throw listError(error);
  return toTripList(data);
}

export async function renameTripList(id: string, rawName: string): Promise<string> {
  const name = cleanListName(rawName);
  if (!name) throw new Error('Give the list a name.');
  const { error } = await supabase.from('trip_lists').update({ name }).eq('id', id);
  if (error) throw listError(error);
  return name;
}

export async function deleteTripList(id: string): Promise<void> {
  const { error } = await supabase.from('trip_lists').delete().eq('id', id);
  if (error) throw error;
}

/** The city most places in a list share, to pre-fill the trip planner. */
export function mainCity(places: ReadonlyArray<{ city?: string | null }>): string | null {
  const counts = new Map<string, number>();
  for (const p of places) {
    const city = p.city?.trim();
    if (city) counts.set(city, (counts.get(city) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [city, count] of counts) {
    if (count > bestCount) {
      best = city;
      bestCount = count;
    }
  }
  return best;
}
